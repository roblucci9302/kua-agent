// kua : une réponse coupée par sa longueur maximale. Vu avec un vrai modèle le 28/12/2026 : l'agent réfléchit longuement,
// atteint la borne avant d'écrire un seul fichier, et le travail s'arrête là. Couture : la vraie boucle du moteur
// (SessionPrompt.prompt) face au faux fournisseur de test, dont `finish("length")` coupe la réponse.
// « kua reprise coupee » : même couture, mais la réponse est perdue en route (connexion, erreur dans le flux, fin absente).
// « kua reprise bornee » : ce qui ne se reprend jamais, et où les reprises s'arrêtent, au nombre exact de demandes reçues.
import { describe, expect, spyOn } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import path from "node:path"
import { Effect, Fiber, Option, Schema } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { EventV2Bridge } from "@/event-v2-bridge"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { KiloSessionProcessor } from "@/kilocode/session/processor"
import { KiloSessionPromptQueue } from "@/kilocode/session/prompt-queue"
import { annonceSesFins } from "@/kua/reponse-coupee"
import { Permission } from "@/permission"
import { SessionCompaction } from "@/session/compaction"
import type { MessageV2 } from "@/session/message-v2"
import { SessionPrompt } from "@/session/prompt"
import { SessionRetry } from "@/session/retry"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { pollWithTimeout, testEffect } from "../lib/effect"
import { httpError, raw, reply, TestLLMServer, type Item, type Reply } from "../lib/llm-server"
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
      EventV2Bridge.node,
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
/** Un modèle au nom neuf à chaque essai : le moteur ne l'a jamais vu annoncer une fin. */
const muet = (nom: string) => (url: string) => {
  const { model: _, provider, ...reste } = config(url)
  const limit = provider.test.models["test-model"].limit
  return { ...reste, model: `test/${nom}`, provider: { test: { ...provider.test, models: { [nom]: { name: "Muet", limit } } } } }
}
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

/** L'événement que la vraie passerelle écrit à la place de celui du fournisseur, après `debut` ; à l'ouverture de `porte`, s'il y en a une. */
function erreurDeLaPasserelle(recu: Objet, debut: Reply = reply(), porte?: Promise<void>): Item {
  const item = debut.item()
  const refus = lireErreurDeFlux("deepseek", recu)
  if (item.type !== "sse" || !refus) throw new Error("la passerelle ne voit pas d'erreur ici")
  const ecrit: unknown = JSON.parse(ecrireErreurDeFlux("chat", refus, false).slice("data: ".length))
  return raw({ head: [...item.head, ...item.tail], wait: porte, tail: [ecrit] })
}

const erreur = (code: number): Objet => ({ error: { code, message: "Provider returned error" } })
const outilLance = (command: string) => (porte: Promise<void>) =>
  couper(reply().tool("bash", { command, description: "Laisse une trace" }), porte)
const LONGUE = `${LANCER} && sleep 5` // coupée bien avant sa fin

/** Kua demande avant `sleep`, que le projet ne peut pas permettre : la carte est acceptée, comme par l'utilisateur. */
const accepter = Effect.fn(function* () {
  const permission = yield* Permission.Service
  yield* permission.list().pipe(
    Effect.flatMap((cartes) =>
      Effect.forEach(cartes, ({ id }) => permission.reply({ requestID: id, reply: "once" }).pipe(Effect.ignore)),
    ),
    Effect.andThen(Effect.sleep("20 millis")),
    Effect.forever,
    Effect.forkScoped,
  )
})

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
  yield* accepter()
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

/** Remplace l'attente entre deux reprises, et note le numéro que chacune reçoit. */
const attendre = Effect.fn(function* (duree: () => number) {
  const numeros: number[] = []
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      spyOn(SessionRetry, "delay").mockImplementation((numero) => {
        numeros.push(numero)
        return duree()
      }),
    ),
    (espion) => Effect.sync(() => espion.mockRestore()),
  )
  return numeros
})
const COURTE = () => 5

/** Le tour entier face à ces réponses : combien de demandes, quelles attentes, et ce que l'utilisateur en voit. */
const borner = Effect.fn(function* (reponses: readonly (Item | Reply)[]) {
  const attentes = yield* attendre(COURTE)
  const llm = yield* TestLLMServer
  const sessions = yield* Session.Service
  const session = yield* sessions.create({ title: "Bornée" })
  let publiees = 0
  const cesser = yield* (yield* EventV2Bridge.Service).listen((evenement) => {
    if (evenement.type !== Session.Event.Error.type) return Effect.void
    if (Schema.decodeUnknownSync(Session.Event.Error.data)(evenement.data).sessionID === session.id) publiees += 1
    return Effect.void
  })
  yield* Effect.addFinalizer(() => cesser)
  // Comme après une première réponse ordinaire : ce modèle annonce ses fins.
  annonceSesFins({ providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test-model") })
  yield* llm.push(...reponses)
  const fini = yield* (yield* SessionPrompt.Service)
    .prompt({ sessionID: session.id, parts: [{ type: "text", text: "DEMANDE" }] })
    .pipe(Effect.timeoutOption(DELAI_TOUR))
  const messages = yield* sessions.messages({ sessionID: session.id })
  return {
    fin: Option.isSome(fini) && fini.value.info.role === "assistant" ? fini.value.info.finish : "jamais fini",
    erreurs: messages.flatMap(({ info }) => (info.role === "assistant" && info.error ? [info.error.name] : [])),
    publiees,
    attentes,
    textes: messages.flatMap(({ parts }) => parts.flatMap((part) => (part.type === "text" ? [part.text] : []))),
    appels: yield* llm.calls,
    requetes: (yield* llm.inputs).map((requete) => JSON.stringify(requete)),
  }
})

const sansResume = (url: string) => ({ ...config(url), compaction: { auto: false } })
const TROP_LONG: Objet = { error: { code: "context_length_exceeded", message: "trop long" } }

/** Une seule demande, quoi qu'il arrive : la première réponse n'est jamais reprise. */
const JAMAIS_REPRIS: readonly {
  readonly cas: string
  readonly reponse: () => Item | Reply
  readonly erreurs: readonly string[]
  readonly reglages?: (url: string) => ReturnType<typeof config>
}[] = [
  {
    cas: "plafond de dépense atteint",
    reponse: () => httpError(402, { error: { message: "Le plafond de dépense du jour est atteint.", code: "kua_plafond" } }),
    erreurs: ["APIError"],
  },
  {
    cas: "refus définitif dans le flux, après du texte",
    reponse: () => erreurDeLaPasserelle(erreur(402), reply().text(MOITIE)),
    erreurs: ["APIError"],
  },
  {
    cas: "demande mal formée",
    reponse: () => httpError(400, { error: { message: "champ inconnu" } }),
    erreurs: ["APIError"],
  },
  {
    cas: "demande mal formée, dite dans le flux après du texte",
    reponse: () => erreurDeLaPasserelle(erreur(400), reply().text(MOITIE)),
    erreurs: ["APIError"],
  },
  {
    cas: "contexte trop long, résumé automatique éteint",
    reponse: () => erreurDeLaPasserelle(TROP_LONG, reply().text(MOITIE)),
    erreurs: ["ContextOverflowError"],
    reglages: sansResume,
  },
  {
    cas: "réponse bloquée par le filtre du fournisseur",
    reponse: () => reply().text(MOITIE).contentFilter(),
    erreurs: ["ContentFilterError"],
  },
  { cas: "raison inconnue mais annoncée", reponse: () => reply().text(MOITIE).finish("bizarre"), erreurs: [] },
  { cas: "dernier pas permis", reponse: () => reply().text(MOITIE), erreurs: ["APIError"], reglages: unSeulPas },
]

/** Une panne qui dure. */
const SANS_FIN: readonly (readonly [cas: string, panne: (n: number) => Item | Reply])[] = [
  ["sans un mot", (n) => reply().text(`PART_${n}`)],
  ["en erreur 502", (n) => erreurDeLaPasserelle(erreur(502), reply().text(`PART_${n}`))],
]

/** Un fournisseur à part, qui s'éteint et se rallume sur le même port. */
async function fournisseurQuiTombe(reponses: Reply[]) {
  let appels = 0
  const ecrire = (reponse: Reply | undefined) => {
    const item = (reponse ?? reply().text("de trop").stop()).item()
    if (item.type !== "sse") throw new Error("une réponse en flux est attendue")
    return [...item.head, ...item.tail].map((un) => `data: ${JSON.stringify(un)}\n\n`).join("") + "data: [DONE]\n\n"
  }
  const ouvrir = (port: number) =>
    new Promise<Server>((pret, echec) => {
      const neuf = createServer((demande, reponse) => {
        demande.resume().on("end", () => {
          appels += 1
          reponse.writeHead(200, { "content-type": "text/event-stream", connection: "close" })
          reponse.end(ecrire(reponses.shift()))
        })
      })
      neuf.once("error", echec)
      neuf.listen(port, "127.0.0.1", () => pret(neuf))
    })
  let serveur = await ouvrir(0)
  const adresse = serveur.address()
  if (!adresse || typeof adresse === "string") throw new Error("un port est attendu")
  return {
    url: `http://127.0.0.1:${adresse.port}/v1`,
    appels: () => appels,
    eteindre: () => {
      serveur.close()
      serveur.closeAllConnections()
    },
    rallumer: async () => {
      serveur = await ouvrir(adresse.port)
    },
  }
}

describe("kua reprise bornee", () => {
  for (const { cas, reponse, erreurs, reglages = config } of JAMAIS_REPRIS)
    it.live(
      `une seule demande : ${cas}`,
      () =>
        provideTmpdirServer(
          () =>
            Effect.gen(function* () {
              const vu = yield* borner([reponse(), reply().text(SUITE).stop()])
              expect(vu).toMatchObject({ appels: 1, erreurs, publiees: erreurs.length, attentes: [] })
              expect(vu.textes).not.toContain(SUITE)
            }),
          { config: reglages },
        ),
      DUREE_MAX,
    )

  it.live(
    "contexte trop long : le résumé s'en charge, sans reprise",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* borner([
              erreurDeLaPasserelle(TROP_LONG, reply().text(MOITIE)),
              reply().text("RESUME").stop(),
              reply().text(SUITE).stop(),
            ])
            expect(vu).toMatchObject({ fin: "stop", attentes: [] })
            for (const requete of vu.requetes) expect(requete).not.toContain(MARQUE)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  for (const [cas, panne] of SANS_FIN)
    it.live(
      `perdue ${cas} quatre fois de suite : quatre demandes, puis une erreur visible`,
      () =>
        provideTmpdirServer(
          () =>
            Effect.gen(function* () {
              const vu = yield* borner(Array.from({ length: REPRISES_MAX + 3 }, (_, n) => panne(n)))
              expect(vu).toMatchObject({
                appels: REPRISES_MAX + 1,
                erreurs: ["APIError"],
                publiees: 1,
                attentes: [1, 2, 3],
                textes: ["DEMANDE", "PART_0", "PART_1", "PART_2", "PART_3"],
              })
            }),
          { config },
        ),
      DUREE_MAX,
    )

  it.live(
    "un modèle qui n'annonce jamais ses fins : une seule reprise pour s'en assurer, puis plus aucune, et pas d'erreur",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const attentes = yield* attendre(COURTE)
            const llm = yield* TestLLMServer
            const sessions = yield* Session.Service
            const session = yield* sessions.create({ title: "Muette" })
            yield* llm.push(...["A", "B", "C", "de trop"].map((texte) => reply().text(texte)))
            const demander = (yield* SessionPrompt.Service).prompt({
              sessionID: session.id,
              parts: [{ type: "text", text: "DEMANDE" }],
            })
            yield* demander
            expect(yield* llm.calls).toBe(2)
            yield* demander
            expect(yield* llm.calls).toBe(3)
            const messages = yield* sessions.messages({ sessionID: session.id })
            expect(messages.flatMap(({ info }) => (info.role === "assistant" && info.error ? [info.error.name] : []))).toEqual([])
            expect(attentes).toEqual([1])
          }),
        { config: muet("muet-texte") },
      ),
    DUREE_MAX,
  )

  it.live(
    "un modèle jamais entendu qui ne rend rien : trois reprises, puis une erreur, jamais un arrêt muet",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* borner(Array.from({ length: REPRISES_MAX + 3 }, () => reply()))
            expect(vu).toMatchObject({
              appels: REPRISES_MAX + 1,
              erreurs: ["APIError"],
              publiees: 1,
              attentes: [1, 2, 3],
              textes: ["DEMANDE"],
            })
          }),
        { config: muet("muet-vide") },
      ),
    DUREE_MAX,
  )

  it.live(
    "un modèle muet qui travaille avec des outils ne paie aucune reprise",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const ecrire = (nom: string) => reply().tool("write", { filePath: path.join(dir, nom), content: "a" }).finish("")
            const vu = yield* borner([ecrire("a.txt"), ecrire("b.txt"), reply().text("FINI"), reply().text("de trop")])
            expect(vu).toMatchObject({ appels: 3, erreurs: [], publiees: 0, attentes: [], textes: ["DEMANDE", "FINI"] })
            expect(existsSync(path.join(dir, "b.txt"))).toBe(true)
          }),
        { config: muet("muet-outils") },
      ),
    DUREE_MAX,
  )

  it.live(
    "un seul compteur pour les réponses trop longues et les réponses perdues ; seules les secondes attendent",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* borner([
              coupee("A"),
              reply().text("B"),
              coupee("C"),
              reply().text("D"),
              reply().text("E").stop(),
            ])
            expect(vu).toMatchObject({ appels: 4, erreurs: ["APIError"], publiees: 1, attentes: [2] })
            expect(vu.textes).toEqual(["DEMANDE", "A", "B", "C", "D"])
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "un pas réussi remet le compteur à zéro ; aucune panne rattrapée n'est annoncée en erreur",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const pannes = () => [
              reply().text("P"),
              erreurDeLaPasserelle(erreur(502), reply().text("P")),
              reply().finish("error"),
            ]
            const vu = yield* borner([
              ...pannes(),
              reply().tool("write", { filePath: path.join(dir, "a.txt"), content: "a" }),
              ...pannes(),
              reply().text("FINI").stop(),
            ])
            expect(vu).toMatchObject({
              fin: "stop",
              appels: 2 * REPRISES_MAX + 2,
              erreurs: [],
              publiees: 0,
              attentes: [1, 2, 3, 1, 2, 3],
            })
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "arrêt demandé pendant l'attente : rien ne repart, et ce qui est écrit reste",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            yield* attendre(() => 600_000)
            const llm = yield* TestLLMServer
            const sessions = yield* Session.Service
            const moteur = yield* SessionPrompt.Service
            const statut = yield* SessionStatus.Service
            const session = yield* sessions.create({ title: "Arrêtée" })
            yield* llm.push(reply().text(MOITIE), reply().text(SUITE).stop())
            const tour = yield* moteur
              .prompt({ sessionID: session.id, parts: [{ type: "text", text: "DEMANDE" }] })
              .pipe(Effect.forkChild)
            const etat = yield* pollWithTimeout(
              statut.get(session.id).pipe(Effect.map((vu) => (vu.type === "retry" ? vu : undefined))),
              "le moteur n'attend pas avant de reprendre",
              DELAI_PANNE,
            )
            expect(etat.attempt).toBe(1)
            yield* moteur.cancel(session.id)
            expect(Option.isSome(yield* Fiber.await(tour).pipe(Effect.timeoutOption(DELAI_PANNE)))).toBe(true)
            expect((yield* statut.get(session.id)).type).toBe("idle")
            expect(yield* llm.calls).toBe(1)
            const dernier = (yield* sessions.messages({ sessionID: session.id })).at(-1)
            expect(dernier?.info.role === "assistant" && dernier.info.error?.name).toBe("MessageAbortedError")
            expect(dernier?.parts.some((part) => part.type === "text" && part.text === MOITIE)).toBe(true)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "un outil interrompu par la panne n'est pas relancé : l'IA apprend qu'il a pu agir en partie",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            yield* attendre(COURTE)
            const vu = yield* traverser(
              {
                cas: "erreur 502 dans le flux, outil lancé et pas fini",
                reponse: (porte) =>
                  erreurDeLaPasserelle(
                    erreur(502),
                    reply().tool("bash", { command: LONGUE, description: "Laisse une trace" }),
                    porte,
                  ),
                recu: (_, ici) => existsSync(path.join(ici, TRACE)),
                ensuite: relancer(LONGUE),
              },
              dir,
            )
            expect(vu).toMatchObject({
              tour: "fini",
              fin: "stop",
              erreurs: [],
              outils: ["write", "bash"],
              enSuspens: 0,
              lancements: 1,
              appels: 3,
            })
            expect(JSON.stringify((yield* (yield* TestLLMServer).inputs)[2])).toContain("may have acted in part")
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "le fournisseur disparaît pendant l'attente : la demande est gardée, et le travail finit à son retour",
    () =>
      Effect.gen(function* () {
        const faux = yield* Effect.acquireRelease(
          Effect.promise(() => fournisseurQuiTombe([reply().text(MOITIE), reply().text(SUITE).stop()])),
          ({ eteindre }) => Effect.sync(eteindre),
        )
        // La sonde de Kua : aucun site extérieur n'est joint.
        const avant = process.env.KUA_SONDE_LOCALE
        yield* Effect.acquireRelease(
          Effect.sync(() => void (process.env.KUA_SONDE_LOCALE = "1")),
          () =>
            Effect.sync(() => {
              if (avant === undefined) delete process.env.KUA_SONDE_LOCALE
              else process.env.KUA_SONDE_LOCALE = avant
            }),
        )
        yield* provideTmpdirServer(
          () =>
            Effect.gen(function* () {
              // Il s'éteint au moment où l'attente commence.
              yield* attendre(() => {
                faux.eteindre()
                return 200
              })
              const sessions = yield* Session.Service
              const statut = yield* SessionStatus.Service
              const session = yield* sessions.create({ title: "Disparu" })
              const tour = yield* (yield* SessionPrompt.Service)
                .prompt({ sessionID: session.id, parts: [{ type: "text", text: "DEMANDE" }] })
                .pipe(Effect.forkChild)
              yield* pollWithTimeout(
                statut.get(session.id).pipe(Effect.map((vu) => vu.type === "offline" || undefined)),
                "le moteur n'attend pas le retour du fournisseur",
                DELAI_PANNE,
              )
              expect(faux.appels()).toBe(1)
              yield* Effect.promise(faux.rallumer)
              const fini = yield* Fiber.join(tour).pipe(Effect.timeoutOption(DELAI_TOUR))
              expect(Option.isSome(fini)).toBe(true)
              expect(faux.appels()).toBe(2)
              const messages = yield* sessions.messages({ sessionID: session.id })
              expect(
                messages.flatMap(({ parts }) => parts.flatMap((part) => (part.type === "text" ? [part.text] : []))),
              ).toEqual(["DEMANDE", MOITIE, SUITE])
              expect(messages.some(({ info }) => info.role === "assistant" && info.error)).toBe(false)
            }),
          { config: () => config(faux.url) },
        )
      }),
    DUREE_MAX,
  )
})
