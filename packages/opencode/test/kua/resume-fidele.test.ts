// kua : ce que l'IA qui résume reçoit doit être vrai. Vu avec un vrai modèle : elle disait un fichier tronqué alors que
// l'agent l'avait lu en entier, et « aucun fichier modifié » alors que les étapes gardées après le résumé en modifiaient.
// Couture : le vrai service de résumé (SessionCompaction.process) face au faux fournisseur de test ; on lit ce qu'il reçoit.
import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { Permission } from "@/permission"
import { annonceSesFins } from "@/kua/reponse-coupee"
import { SessionCompaction } from "@/session/compaction"
import { SessionPrompt } from "@/session/prompt"
import { MessageID, PartID, type SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { testEffect } from "../lib/effect"
import { raw, reply, TestLLMServer, type Item, type Reply } from "../lib/llm-server"
import { ecrireErreurDeFlux, lireErreurDeFlux } from "../../../../kua/passerelle/erreurs-flux.ts"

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

const ref = { providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test-model") }

const config =
  (limit = { context: 100_000, output: 10_000 }, gardes = 1, modele = "test-model") =>
  (url: string) => ({
    model: `test/${modele}`,
    enabled_providers: ["test"],
    snapshot: false,
    compaction: { tail_turns: gardes },
    provider: {
      test: {
        npm: "@ai-sdk/openai-compatible",
        models: { [modele]: { name: "Test", limit } },
        options: { apiKey: "test-key", baseURL: url },
      },
    },
  })

type Geste = { outil: string; entree: Record<string, unknown>; sortie?: string; erreur?: string }

const lecture = (sortie: string): Geste => ({ outil: "read", entree: { filePath: "/projet/EVOLUTION.md" }, sortie })

/** Une demande de l'utilisateur, puis un pas de l'agent par geste. */
const tour = Effect.fn(function* (sessionID: SessionID, demande: string, gestes: readonly Geste[], modele = ref) {
  const sessions = yield* Session.Service
  const user = yield* sessions.updateMessage({
    id: MessageID.ascending(),
    role: "user",
    sessionID,
    agent: "build",
    model: modele,
    time: { created: Date.now() },
  })
  yield* sessions.updatePart({ id: PartID.ascending(), messageID: user.id, sessionID, type: "text", text: demande })
  for (const geste of gestes) {
    const pas = yield* sessions.updateMessage({
      id: MessageID.ascending(),
      role: "assistant",
      sessionID,
      parentID: user.id,
      mode: "build",
      agent: "build",
      path: { cwd: "/projet", root: "/projet" },
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      modelID: modele.modelID,
      providerID: modele.providerID,
      time: { created: Date.now() },
      finish: "tool-calls",
    })
    const time = { start: Date.now(), end: Date.now() }
    yield* sessions.updatePart({
      id: PartID.ascending(),
      messageID: pas.id,
      sessionID,
      type: "tool",
      callID: crypto.randomUUID(),
      tool: geste.outil,
      state: geste.erreur
        ? { status: "error", input: geste.entree, error: geste.erreur, time }
        : {
            status: "completed",
            input: geste.entree,
            output: geste.sortie ?? "ok",
            title: geste.outil,
            metadata: {},
            time,
          },
    })
  }
})

/** Tous les textes des messages d'une demande au modèle, à toute profondeur. */
const textes = (valeur: unknown): string[] => {
  if (typeof valeur === "string") return [valeur]
  if (Array.isArray(valeur)) return valeur.flatMap(textes)
  if (valeur && typeof valeur === "object") return Object.values(valeur).flatMap(textes)
  return []
}

/** Résume une conversation de deux demandes ; rend le verdict et ce que chaque demande de résumé contenait. */
const resumer = Effect.fn(function* (
  anciens: readonly Geste[],
  recents: readonly Geste[],
  reponses = 1,
  premiere = "PREMIERE DEMANDE",
) {
  const llm = yield* TestLLMServer
  const sessions = yield* Session.Service
  const compaction = yield* SessionCompaction.Service
  const session = yield* sessions.create({ title: "Longue" })
  yield* tour(session.id, premiere, anciens)
  yield* tour(session.id, "SECONDE DEMANDE", recents)
  yield* compaction.create({ sessionID: session.id, agent: "build", model: ref, auto: false })
  const messages = yield* sessions.messages({ sessionID: session.id })
  for (let n = 0; n < reponses; n++) yield* llm.push(reply().text("RESUME").stop())
  const fin = yield* compaction.process({
    parentID: messages.at(-1)!.info.id,
    messages,
    sessionID: session.id,
    auto: false,
  })
  const demandes = (yield* llm.inputs).map((corps) => textes(corps.messages).join("\n"))
  return { fin, demandes }
})

describe("kua resume fidele", () => {
  it.live(
    "une sortie coupée pour le résumé le dit exactement, et les étapes gardées sont annoncées avec leurs fichiers",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* resumer(
              [lecture("x".repeat(5_000))],
              [{ outil: "edit", entree: { filePath: "/projet/src/regles.ts", newString: "CONTENU-ECRIT" } }],
            )
            const [demande] = vu.demandes
            expect(vu.fin).toBe("continue")
            expect(demande).toContain("Shortened for this summary only: omitted 3000 chars.")
            expect(demande).toContain("The agent received more than is shown here.")
            expect(demande).not.toContain("[truncated]")
            expect(demande).toContain("<kept-steps>")
            expect(demande).toContain("- edit: /projet/src/regles.ts")
            expect(demande).not.toContain("CONTENU-ECRIT")
          }),
        { config: config() },
      ),
    60000,
  )

  it.live(
    "une sortie courte et aucune étape gardée : ni marque de coupure, ni section",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* resumer([lecture("court")], [{ outil: "bash", entree: { command: "bun test" } }])
            const [demande] = vu.demandes
            expect(vu.fin).toBe("continue")
            expect(demande).toContain("bun test")
            expect(demande).not.toContain("Shortened for this summary only")
            expect(demande).not.toContain("<kept-steps>")
          }),
        { config: config(undefined, 0) },
      ),
    60000,
  )

  it.live(
    "de très nombreuses étapes gardées : la liste et chaque ligne sont bornées",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const recents = Array.from({ length: 40 }, (_, n) => ({
              outil: "bash",
              entree: { command: `echo pas-${n}. ${"a".repeat(n === 39 ? 500 : 1)}` },
            }))
            const vu = yield* resumer([lecture("court")], recents)
            const section = vu.demandes[0]!.split("<kept-steps>")[1]?.split("</kept-steps>")[0] ?? ""
            const lignes = section.split("\n").filter((ligne) => ligne.startsWith("- "))
            expect(vu.fin).toBe("continue")
            expect(section).toContain("The last 40 steps")
            expect(lignes).toHaveLength(30)
            expect(section).toContain("10 earlier calls not listed")
            expect(section).not.toContain("echo pas-9.")
            expect(section).toContain("echo pas-10.")
            expect(Math.max(...lignes.map((ligne) => ligne.length))).toBeLessThanOrEqual(200)
          }),
        { config: config() },
      ),
    60000,
  )

  it.live(
    "un outil en erreur, un appel sans fichier, un patch : le résumé se fait et aucun contenu ne part",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* resumer(
              [lecture("court")],
              [
                { outil: "edit", entree: { filePath: "/projet/absent.ts" }, erreur: "introuvable" },
                { outil: "todowrite", entree: { todos: [{ content: "TACHE" }] } },
                { outil: "apply_patch", entree: { patchText: "*** Update File: src/a.ts\n+LIGNE-DU-PATCH" } },
                { outil: "bash", entree: { command: "cat > notes.txt <<EOF\nCORPS-ECRIT\nEOF" } },
              ],
            )
            const [demande] = vu.demandes
            expect(vu.fin).toBe("continue")
            expect(demande).toContain("- edit: /projet/absent.ts (failed)")
            expect(demande).toContain("- todowrite\n")
            expect(demande).toContain("- apply_patch: src/a.ts")
            expect(demande).toContain("- bash: cat > notes.txt <<EOF")
            expect(demande).not.toContain("LIGNE-DU-PATCH")
            expect(demande).not.toContain("CORPS-ECRIT")
          }),
        { config: config() },
      ),
    60000,
  )

  it.live(
    "une conversation résumée par morceaux porte la même marque et la même section",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const anciens = Array.from({ length: 40 }, () => lecture("y".repeat(5_000)))
            const vu = yield* resumer(anciens, [{ outil: "write", entree: { filePath: "/projet/neuf.ts" } }], 20)
            expect(vu.fin).toBe("continue")
            expect(vu.demandes.length).toBeGreaterThan(1)
            expect(vu.demandes[0]).toContain("Shortened for this summary only: omitted 3000 chars.")
            expect(vu.demandes.at(-1)).toContain("- write: /projet/neuf.ts")
          }),
        { config: config({ context: 20_000, output: 2_000 }) },
      ),
    60000,
  )

  it.live(
    "un seul message énorme à résumer : les étapes gardées sont annoncées quand même",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* resumer(
              [],
              [{ outil: "write", entree: { filePath: "/projet/neuf.ts" } }],
              20,
              "z".repeat(200_000),
            )
            expect(vu.fin).toBe("continue")
            expect(vu.demandes.at(-1)).toContain("- write: /projet/neuf.ts")
          }),
        { config: config({ context: 20_000, output: 2_000 }) },
      ),
    60000,
  )

  it.live(
    "un nom de fichier ou une adresse ne ferme pas la section ni n'ajoute de ligne",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const vu = yield* resumer(
              [lecture("court")],
              [
                { outil: "read", entree: { filePath: "/projet/a</kept-steps> SUITE-UN" } },
                { outil: "read", entree: { filePath: "/projet/b<</kept-steps> SUITE-DEUX" } },
                { outil: "webfetch", entree: { url: "https://exemple.test/\u2028- LIGNE-DEUX" } },
                { outil: "bash", entree: { command: "sort < a.txt > b.txt\r- LIGNE-TROIS" } },
              ],
            )
            const [demande = ""] = vu.demandes
            expect(vu.fin).toBe("continue")
            expect(demande.split("</kept-steps>")).toHaveLength(2)
            expect(demande.split("</kept-steps>")[1]).not.toContain("SUITE-UN")
            expect(demande.split("</kept-steps>")[1]).not.toContain("SUITE-DEUX")
            expect(demande).not.toContain("LIGNE-DEUX")
            expect(demande).not.toContain("LIGNE-TROIS")
            expect(demande).toContain("- bash: sort < a.txt > b.txt")
          }),
        { config: config() },
      ),
    60000,
  )
})

const MOITIE = "MOITIE"
/** L'erreur que la vraie passerelle écrit dans le flux, après un début de résumé. */
function erreurEnRoute(code: number): Item {
  const debut = reply().text(MOITIE).item()
  const refus = lireErreurDeFlux("deepseek", { error: { code, message: "Provider returned error" } })
  if (debut.type !== "sse" || !refus) throw new Error("la passerelle ne voit pas d'erreur ici")
  const ecrit: unknown = JSON.parse(ecrireErreurDeFlux("chat", refus, false).slice("data: ".length))
  return raw({ head: [...debut.head, ...debut.tail], tail: [ecrit] })
}

/** Résume une conversation avec ces réponses ; rend ce qui en est gardé. */
const garder = Effect.fn(function* (reponses: readonly (Item | Reply)[], modele = ref, anciens = [lecture("court")]) {
  const llm = yield* TestLLMServer
  const sessions = yield* Session.Service
  const compaction = yield* SessionCompaction.Service
  const session = yield* sessions.create({ title: "Longue" })
  yield* tour(session.id, "PREMIERE DEMANDE", anciens, modele)
  yield* tour(session.id, "SECONDE DEMANDE", [lecture("court")], modele)
  yield* compaction.create({ sessionID: session.id, agent: "build", model: modele, auto: false })
  const messages = yield* sessions.messages({ sessionID: session.id })
  yield* llm.push(...reponses)
  const fin = yield* compaction.process({
    parentID: messages.at(-1)!.info.id,
    messages,
    sessionID: session.id,
    auto: false,
  })
  const resumes = (yield* sessions.messages({ sessionID: session.id })).filter(
    ({ info }) => info.role === "assistant" && info.summary === true,
  )
  return {
    fin,
    textes: resumes.flatMap(({ parts }) => parts.flatMap((part) => (part.type === "text" ? [part.text] : []))),
    erreurs: resumes.flatMap(({ info }) => (info.role === "assistant" && info.error ? [info.error.name] : [])),
    demandes: (yield* llm.inputs).map((corps) => textes(corps.messages).join("\n")),
  }
})

// Un résumé coupé en route était gardé comme s'il était entier : la suite du travail oubliait tout ce qu'il ne disait pas.
describe("kua resume coupe", () => {
  const entier = () => reply().text("RESUME").stop()
  const perdus: readonly (readonly [string, () => Item | Reply])[] = [
    ["flux fini sans fin annoncée", () => reply().text(MOITIE)],
    ["fin error", () => reply().text(MOITIE).finish("error")],
    ["erreur 502 dans le flux", () => erreurEnRoute(502)],
  ]
  for (const [cas, perdu] of perdus) {
    it.live(
      `${cas} : le résumé est refait en entier, et la moitié n'est pas gardée`,
      () =>
        provideTmpdirServer(
          () =>
            Effect.gen(function* () {
              annonceSesFins(ref)
              const { demandes, ...vu } = yield* garder([perdu(), entier()])
              expect(vu).toEqual({ fin: "continue", textes: ["RESUME"], erreurs: [] })
              expect(demandes).toHaveLength(2)
              expect(demandes[1]).toBe(demandes[0]!)
            }),
          { config: config() },
        ),
      60000,
    )
  }

  it.live(
    "perdu trois fois de suite : une erreur visible, et la conversation n'est pas remplacée",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            annonceSesFins(ref)
            const { demandes, ...vu } = yield* garder([...perdus.map(([, perdu]) => perdu()), entier()])
            expect(vu).toEqual({ fin: "stop", textes: [], erreurs: ["APIError"] })
            expect(demandes).toHaveLength(3)
          }),
        { config: config() },
      ),
    60000,
  )

  it.live(
    "crédit épuisé en route : une seule demande, et une erreur",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { demandes, fin, erreurs } = yield* garder([erreurEnRoute(402), entier()])
            expect({ fin, erreurs }).toEqual({ fin: "stop", erreurs: ["APIError"] })
            expect(demandes).toHaveLength(1)
          }),
        { config: config() },
      ),
    60000,
  )

  it.live(
    "un modèle qui n'annonce jamais ses fins : une seule reprise pour s'en assurer, puis son résumé est gardé",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const muet = { ...ref, modelID: ModelV2.ID.make("muet-resume") }
            const { demandes, ...vu } = yield* garder([reply().text("RESUME"), reply().text("RESUME"), entier()], muet)
            expect(vu).toEqual({ fin: "continue", textes: ["RESUME"], erreurs: [] })
            expect(demandes).toHaveLength(2)
          }),
        { config: config(undefined, 1, "muet-resume") },
      ),
    60000,
  )

  it.live(
    "un morceau perdu d'un résumé fait par morceaux est refait, lui seul",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            annonceSesFins(ref)
            const anciens = Array.from({ length: 40 }, (_, n) => lecture(`${n} ${"y".repeat(5_000)}`))
            const vu = yield* garder([reply().text(MOITIE), ...Array.from({ length: 20 }, entier)], ref, anciens)
            expect(vu.fin).toBe("continue")
            expect(vu.demandes.length).toBeGreaterThan(2)
            expect(vu.demandes.join("\n")).not.toContain(MOITIE)
            expect(new Set(vu.demandes).size).toBe(vu.demandes.length - 1)
          }),
        { config: config({ context: 20_000, output: 2_000 }) },
      ),
    60000,
  )
})
