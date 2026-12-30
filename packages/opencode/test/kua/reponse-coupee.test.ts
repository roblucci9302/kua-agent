// kua : une réponse coupée par sa longueur maximale. Vu avec un vrai modèle le 28/12/2026 : l'agent réfléchit longuement,
// atteint la borne avant d'écrire un seul fichier, et le travail s'arrête là. Couture : la vraie boucle du moteur
// (SessionPrompt.prompt) face au faux fournisseur de test, dont `finish("length")` coupe la réponse.
// « kua reprise coupee » : même couture, mais la réponse est perdue en route (connexion, erreur dans le flux, fin absente).
import { describe, expect } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { Effect, Fiber, Option } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { KiloSessionProcessor } from "@/kilocode/session/processor"
import { KiloSessionPromptQueue } from "@/kilocode/session/prompt-queue"
import { Permission } from "@/permission"
import { SessionCompaction } from "@/session/compaction"
import type { MessageV2 } from "@/session/message-v2"
import { SessionPrompt } from "@/session/prompt"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { pollWithTimeout, testEffect } from "../lib/effect"
import { raw, reply, TestLLMServer, type Item, type Reply } from "../lib/llm-server"
import { ecrireErreurDeFlux, lireErreurDeFlux } from "../../../../kua/passerelle/erreurs-flux.ts"
import type { Objet } from "../../../../kua/passerelle/types.ts"

const REPRISES_MAX = 3
const MARQUE = "[RESPONSE CUT OFF]"
const AVERTISSEMENTS: string[] = [
  KiloSessionProcessor.OUTPUT_LENGTH_WARNING,
  KiloSessionProcessor.REASONING_LENGTH_WARNING,
]

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
      SessionCompaction.node,
      SessionProjector.node,
      Session.node,
      SessionStatus.node,
      Permission.node,
      BackgroundJob.node,
      Database.node,
      CrossSpawnSpawner.node,
      LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] }),
      LayerNode.make({ service: MemoryService.Service, layer: MemoryService.layer, deps: [] }),
    ]),
    [[KiloSessions.node, KiloSessions.testLayer]],
  ),
)

const config = (url: string) => ({
  model: "test/test-model",
  enabled_providers: ["test"],
  snapshot: false,
  permission: { "*": "allow" as const },
  provider: {
    test: {
      npm: "@ai-sdk/openai-compatible",
      models: { "test-model": { name: "Test", limit: { context: 100000, output: 10000 } } },
      options: { apiKey: "test-key", baseURL: url },
    },
  },
})
/** Un agent qui n'a droit qu'à un pas. */
const unSeulPas = (url: string) => ({ ...config(url), agent: { code: { steps: 1 } } })

/** Le tour entier : la demande, les réponses préparées, puis ce que le fil garde. */
const jouer = Effect.fn(function* (reponses: readonly ReturnType<typeof reply>[]) {
  const llm = yield* TestLLMServer
  const sessions = yield* Session.Service
  // Un titre donné : le moteur n'en demande pas un au modèle.
  const session = yield* sessions.create({ title: "Coupée" })
  for (const une of reponses) yield* llm.push(une)
  const fin = yield* (yield* SessionPrompt.Service).prompt({
    sessionID: session.id,
    parts: [{ type: "text", text: "DEMANDE" }],
  })
  const messages = yield* sessions.messages({ sessionID: session.id })
  const textes = messages.flatMap((message) =>
    message.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])),
  )
  return {
    fin: fin.info.role === "assistant" ? fin.info.finish : undefined,
    textes,
    avertis: textes.filter((texte) => AVERTISSEMENTS.includes(texte)).length,
    demandes: messages.filter((message) => message.info.role === "user").length,
    appels: yield* llm.calls,
    requetes: (yield* llm.inputs).map((requete) => JSON.stringify(requete)),
  }
})

const coupee = (texte: string) => reply().text(texte).finish("length")

describe("kua reponse coupee", () => {
  it.live(
    "le modèle est rappelé et finit, sans avertissement ni message au nom de l'utilisateur",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* jouer([coupee("DEBUT"), reply().text("SUITE").stop()])
            expect(vu.appels).toBe(2)
            expect(vu.fin).toBe("stop")
            expect(vu.textes).toEqual(["DEMANDE", "DEBUT", "SUITE"])
            expect(vu.demandes).toBe(1)
            expect(vu.requetes[0]).not.toContain(MARQUE)
            for (const texte of ["DEMANDE", "DEBUT", MARQUE]) expect(vu.requetes[1]).toContain(texte)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "coupé pendant sa réflexion, avant d'avoir rien écrit, l'agent écrit ensuite son fichier",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const fichier = path.join(dir, "app.txt")
            const vu = yield* jouer([
              reply().reason("REFLEXION").finish("length"),
              reply().tool("write", { filePath: fichier, content: "entier" }),
              reply().text("FINI").stop(),
            ])
            expect(vu.appels).toBe(3)
            expect(vu.avertis).toBe(0)
            expect(readFileSync(fichier, "utf8")).toBe("entier")
            // La consigne ne vaut que pour la demande qui suit la coupure.
            expect(vu.requetes[2]).not.toContain(MARQUE)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "coupé au milieu d'un fichier, rien n'est écrit à moitié et le travail continue",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const moitie = path.join(dir, "moitie.txt")
            const vu = yield* jouer([
              reply().pendingTool("write", { content: "x".repeat(200), filePath: moitie }).finish("length"),
              reply().text("FINI").stop(),
            ])
            expect(vu.appels).toBe(2)
            expect(vu.fin).toBe("stop")
            expect(vu.avertis).toBe(0)
            expect(existsSync(moitie)).toBe(false)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    `coupé sans cesse, il s'arrête après ${REPRISES_MAX} reprises et le dit une fois`,
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* jouer(Array.from({ length: REPRISES_MAX + 3 }, (_, n) => coupee(`PART_${n}`)))
            expect(vu.appels).toBe(REPRISES_MAX + 1)
            expect(vu.fin).toBe("length")
            expect(vu.avertis).toBe(1)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "un pas réussi remet le compte à zéro",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const coupures = Array.from({ length: REPRISES_MAX }, () => coupee("PART"))
            const vu = yield* jouer([
              ...coupures,
              reply().tool("write", { filePath: path.join(dir, "a.txt"), content: "a" }),
              ...coupures,
              reply().text("FINI").stop(),
            ])
            expect(vu.appels).toBe(2 * REPRISES_MAX + 2)
            expect(vu.fin).toBe("stop")
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "un agent au bout de ses pas ne reprend pas",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* jouer([coupee("DEBUT"), reply().text("SUITE").stop()])
            expect(vu.appels).toBe(1)
            expect(vu.avertis).toBe(1)
          }),
        { config: unSeulPas },
      ),
    30000,
  )

  it.live(
    "une nouvelle demande prend la main sur une réponse coupée : aucune suite, donc l'avertissement reste",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const llm = yield* TestLLMServer
            const sessions = yield* Session.Service
            const moteur = yield* SessionPrompt.Service
            const session = yield* sessions.create({ title: "Coupée" })
            const demander = (text: string) =>
              moteur.prompt({ sessionID: session.id, parts: [{ type: "text", text }] }).pipe(Effect.forkChild)
            const porte = Promise.withResolvers<void>()
            yield* llm.push(reply().wait(porte.promise).text("DEBUT").finish("length"), reply().text("AUTRE").stop())

            const premiere = yield* demander("PREMIERE")
            yield* llm.wait(1)
            const seconde = yield* demander("SECONDE")
            yield* pollWithTimeout(
              Effect.sync(() => KiloSessionPromptQueue.hasFollowup(session.id) || undefined),
              "la seconde demande n'attend pas son tour",
            )
            porte.resolve()
            yield* Fiber.join(premiere)
            yield* Fiber.join(seconde)

            const messages = yield* sessions.messages({ sessionID: session.id })
            const avertis = messages.flatMap(({ parts }) =>
              parts.filter((part) => part.type === "text" && AVERTISSEMENTS.includes(part.text)),
            )
            expect(avertis).toHaveLength(1)
            expect(yield* llm.calls).toBe(2)
            expect(JSON.stringify((yield* llm.inputs)[1])).not.toContain(MARQUE)
          }),
        { config },
      ),
    30000,
  )
})

const MOITIE = "MOITIE"
const SUITE = "SUITE"
const TRACE = "trace.txt"
const LANCER = `echo x >> ${TRACE}`
/** Le temps que l'outil ou le texte arrive avant la coupure, puis celui du tour, attente du retour du réseau comprise. */
const DELAI_PANNE = "15 seconds"
const DELAI_TOUR = "35 seconds"
const DUREE_MAX = 55000

type Faux = TestLLMServer["Service"]
type Parties = readonly MessageV2.Part[]

interface Panne {
  readonly cas: string
  /** La deuxième réponse du tour. Une connexion n'est coupée qu'à l'ouverture de `porte`. */
  readonly reponse: (porte: Promise<void>, dir: string) => Item | Reply
  /** Le fait attendu avant de couper : le moteur a bien reçu, ou lancé, ce qui précède. */
  readonly recu?: (parties: Parties, dir: string) => boolean
  /** Ce que le modèle répond après la panne ; sans lui, `finir`. */
  readonly ensuite?: (llm: Faux, dir: string) => Effect.Effect<void>
  /** Les outils que garde le fil après `write`, celui du premier pas. */
  readonly outils?: readonly string[]
  readonly appels?: number
}

const cite = (texte: string) => (demande: { body: Objet }) => JSON.stringify(demande.body).includes(texte)

/** Le modèle ne redit la moitié déjà affichée que si on ne la lui montre plus. */
const finir = Effect.fn(function* (llm: Faux) {
  yield* llm.pushMatch(cite(MOITIE), reply().text(SUITE).stop())
  yield* llm.push(reply().text(`${MOITIE} ${SUITE}`).stop())
})

/** Le modèle ne redemande l'outil que si on ne lui montre pas qu'il a déjà été lancé. */
const relancer = (command: string) =>
  Effect.fn(function* (llm: Faux) {
    yield* llm.pushMatch(cite(LANCER), reply().text(`${MOITIE} ${SUITE}`).stop())
    yield* llm.push(reply().tool("bash", { command, description: "Laisse une trace" }))
    yield* finir(llm)
  })

/** `debut` est envoyé en entier, puis la connexion tombe quand `porte` s'ouvre. */
function couper(debut: Reply, porte: Promise<void>): Item {
  const item = debut.item()
  if (item.type !== "sse") throw new Error("une réponse en flux est attendue")
  return raw({ head: [...item.head, ...item.tail], wait: porte, error: "connexion coupée" })
}

/** L'événement que la vraie passerelle écrit à la place de celui du fournisseur, après `debut`. */
function erreurDeLaPasserelle(recu: Objet, debut: Reply = reply()): Item {
  const item = debut.item()
  const refus = lireErreurDeFlux("deepseek", recu)
  if (item.type !== "sse" || !refus) throw new Error("la passerelle ne voit pas d'erreur ici")
  const ecrit: unknown = JSON.parse(ecrireErreurDeFlux("chat", refus, false).slice("data: ".length))
  return raw({ head: item.head, tail: [...item.tail, ecrit] })
}

const erreur = (code: number): Objet => ({ error: { code, message: "Provider returned error" } })
const outilLance = (command: string) => (porte: Promise<void>) =>
  couper(reply().tool("bash", { command, description: "Laisse une trace" }), porte)
const LONGUE = `${LANCER} && sleep 20` // coupée bien avant sa fin

const PANNES: readonly Panne[] = [
  { cas: "connexion coupée avant tout texte", reponse: () => reply().streamError() },
  {
    cas: "connexion coupée pendant la réflexion",
    reponse: (porte) => couper(reply().reason("REFLEXION"), porte),
    recu: (parties) => parties.some((part) => part.type === "reasoning"),
  },
  {
    cas: "connexion coupée après du texte",
    reponse: (porte) => couper(reply().text(MOITIE), porte),
    recu: (parties) => parties.some((part) => part.type === "text"),
  },
  {
    cas: "connexion coupée au milieu d'un appel d'outil",
    reponse: (porte, dir) =>
      couper(reply().pendingTool("write", { content: "x".repeat(200), filePath: path.join(dir, "b.txt") }), porte),
    recu: (parties) => parties.filter((part) => part.type === "tool").length === 2,
    ensuite: Effect.fn(function* (llm: Faux, dir: string) {
      yield* llm.push(reply().tool("write", { content: "entier", filePath: path.join(dir, "b.txt") }))
      yield* finir(llm)
    }),
    outils: ["write"],
    appels: 4,
  },
  {
    cas: "connexion coupée, outil déjà lancé et fini",
    reponse: outilLance(LANCER),
    recu: (parties) => parties.some((part) => part.type === "tool" && part.tool === "bash" && part.state.status === "completed"),
    ensuite: relancer(LANCER),
    outils: ["bash"],
  },
  {
    cas: "connexion coupée, outil lancé et pas fini",
    reponse: outilLance(LONGUE),
    recu: (_, dir) => existsSync(path.join(dir, TRACE)),
    ensuite: relancer(LONGUE),
    outils: ["bash"],
  },
  { cas: "fin error, sans rien", reponse: () => reply().finish("error") },
  { cas: "fin error, après du texte", reponse: () => reply().text(MOITIE).finish("error") },
  {
    cas: "fin error vue par la passerelle, sans rien",
    reponse: () => erreurDeLaPasserelle({ choices: [{ index: 0, delta: {}, finish_reason: "error" }] }),
  },
  {
    // Le nom que DeepSeek donne à une réponse arrêtée faute de machines libres ; la passerelle le laisse passer.
    cas: "fin insufficient_system_resource, après du texte",
    reponse: () => reply().text(MOITIE).finish("insufficient_system_resource"),
  },
  { cas: "erreur 502 dans le flux, sans rien", reponse: () => erreurDeLaPasserelle(erreur(502)) },
  { cas: "erreur 502 dans le flux, après du texte", reponse: () => erreurDeLaPasserelle(erreur(502), reply().text(MOITIE)) },
  { cas: "erreur 429 dans le flux, après du texte", reponse: () => erreurDeLaPasserelle(erreur(429), reply().text(MOITIE)) },
  { cas: "flux fini sans fin annoncée, sans rien", reponse: () => reply() },
  { cas: "flux fini sans fin annoncée, après du texte", reponse: () => reply().text(MOITIE) },
]

const fois = (texte: string, mot: string) => texte.split(mot).length - 1

/** Un premier pas réussi, la panne, puis un modèle qui répond bien : ce que le tour en fait. */
const traverser = Effect.fn(function* ({ cas, reponse, recu, ensuite = finir }: Panne, dir: string) {
  const llm = yield* TestLLMServer
  const sessions = yield* Session.Service
  const moteur = yield* SessionPrompt.Service
  const session = yield* sessions.create({ title: "Panne" })
  const reponses = sessions
    .messages({ sessionID: session.id })
    .pipe(Effect.map((messages) => messages.filter(({ info }) => info.role === "assistant")))
  const porte = Promise.withResolvers<void>()
  yield* llm.push(reply().tool("write", { filePath: path.join(dir, "a.txt"), content: "a" }), reponse(porte.promise, dir))
  yield* ensuite(llm, dir)

  const tour = yield* moteur
    .prompt({ sessionID: session.id, parts: [{ type: "text", text: "DEMANDE" }] })
    .pipe(Effect.forkChild)
  if (recu)
    yield* pollWithTimeout(
      reponses.pipe(Effect.map((vues) => recu(vues.flatMap(({ parts }) => parts), dir) || undefined)),
      `panne non provoquée, donc rien n'est jugé : ${cas}`,
      DELAI_PANNE,
    ).pipe(Effect.ensuring(Effect.sync(() => porte.resolve())))
  const fini = yield* Fiber.join(tour).pipe(Effect.timeoutOption(DELAI_TOUR))
  const etat = yield* (yield* SessionStatus.Service).get(session.id)

  const vues = yield* reponses
  const parties = vues.flatMap(({ parts }) => parts)
  const texte = parties.flatMap((part) => (part.type === "text" && !part.ignored ? [part.text] : [])).join("\n")
  const outils = parties.flatMap((part) => (part.type === "tool" ? [part] : []))
  const trace = path.join(dir, TRACE)
  return {
    tour: Option.isSome(fini) ? "fini" : `jamais fini : ${etat.type}`,
    fin: Option.isSome(fini) && fini.value.info.role === "assistant" ? fini.value.info.finish : undefined,
    erreurs: vues.flatMap(({ info }) =>
      info.role === "assistant" && info.error ? [`${info.error.name} ${JSON.stringify(info.error.data)}`] : [],
    ),
    moities: fois(texte, MOITIE),
    suites: fois(texte, SUITE),
    outils: outils.map((part) => part.tool),
    enSuspens: outils.filter(({ state }) => state.status === "pending" || state.status === "running").length,
    lancements: existsSync(trace) ? fois(readFileSync(trace, "utf8"), "x") : 0,
    appels: yield* llm.calls,
  }
})

describe("kua reprise coupee", () => {
  for (const panne of PANNES)
    it.live(
      panne.cas,
      () =>
        provideTmpdirServer(
          ({ dir }) =>
            Effect.gen(function* () {
              const { outils = [], appels = 3 } = panne
              expect(yield* traverser(panne, dir)).toEqual({
                tour: "fini",
                fin: "stop",
                erreurs: [],
                moities: 1,
                suites: 1,
                outils: ["write", ...outils],
                enSuspens: 0,
                lancements: outils.includes("bash") ? 1 : 0,
                appels,
              })
            }),
          { config },
        ),
      DUREE_MAX,
    )
})
