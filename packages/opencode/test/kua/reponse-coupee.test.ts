// kua : une réponse coupée par sa longueur maximale. Vu avec un vrai modèle le 28/12/2026 : l'agent réfléchit longuement,
// atteint la borne avant d'écrire un seul fichier, et le travail s'arrête là. Couture : la vraie boucle du moteur
// (SessionPrompt.prompt) face au faux fournisseur de test, dont `finish("length")` coupe la réponse.
import { describe, expect } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { Effect, Fiber } from "effect"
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
import { SessionPrompt } from "@/session/prompt"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { pollWithTimeout, testEffect } from "../lib/effect"
import { reply, TestLLMServer } from "../lib/llm-server"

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
