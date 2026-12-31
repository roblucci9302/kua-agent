// kua : un travail arrêté n'a plus de demande d'accord ouverte. Coutures : le vrai service de conversation face au faux
// modèle, « Arrêter » (SessionPrompt.cancel) et la réponse à la carte (Permission.reply), tels que l'écran les envoie.
import { describe, expect } from "bun:test"
import { existsSync } from "node:fs"
import path from "node:path"
import { Effect, Exit, Fiber } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { EventV2Bridge } from "@/event-v2-bridge"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { Permission } from "@/permission"
import { SessionPrompt } from "@/session/prompt"
import type { SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { awaitWithTimeout, pollWithTimeout, testEffect } from "../lib/effect"
import { reply, TestLLMServer } from "../lib/llm-server"

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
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

const DELAI = "15 seconds"

const config = (url: string) => ({
  model: "test/test-model",
  enabled_providers: ["test"],
  snapshot: false,
  permission: { "*": "allow" as const, bash: { "*": "ask" as const } },
  provider: {
    test: {
      npm: "@ai-sdk/openai-compatible",
      models: { "test-model": { name: "Test", limit: { context: 100000, output: 10000 } } },
      options: { apiKey: "test-key", baseURL: url },
    },
  },
})

const toucher = (fichier: string) => reply().tool("bash", { command: `touch ${fichier}`, description: "Crée le témoin" })

const demarrer = Effect.fn(function* (texte: string) {
  // Un titre donné : le moteur n'en demande pas un au modèle.
  const session = yield* (yield* Session.Service).create({ title: texte })
  const tour = yield* (yield* SessionPrompt.Service)
    .prompt({ sessionID: session.id, parts: [{ type: "text", text: texte }] })
    .pipe(Effect.forkScoped)
  return { id: session.id, tour }
})

const laCarte = Effect.fn(function* (fichier: string) {
  const permission = yield* Permission.Service
  return yield* pollWithTimeout(
    permission
      .list()
      .pipe(Effect.map((liste) => liste.find((carte) => carte.patterns.some((motif) => motif.includes(fichier))))),
    `aucune carte pour ${fichier}`,
    DELAI,
  )
})

/** Les cartes refermées, dans l'ordre où l'écran l'apprend. */
const fermetures = Effect.fn(function* () {
  const vues: { carte: string; reponse: string }[] = []
  const oublier = yield* (yield* EventV2Bridge.Service).listen((event) =>
    Effect.sync(() => {
      if (event.type !== Permission.Event.Replied.type) return
      const { requestID, reply: reponse } = event.data as { requestID: string; reply: string } // le type du signal est vérifié
      vues.push({ carte: requestID, reponse })
    }),
  )
  yield* Effect.addFinalizer(() => oublier)
  return vues
})

describe("kua accord d'un travail arrêté", () => {
  it.live(
    "« Arrêter » referme la carte, et l'accepter ensuite ne lance rien",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const llm = yield* TestLLMServer
            const permission = yield* Permission.Service
            const vues = yield* fermetures()
            yield* llm.push(toucher("temoin-arret"))
            const { id, tour } = yield* demarrer("ARRET")
            const carte = yield* laCarte("temoin-arret")

            yield* (yield* SessionPrompt.Service).cancel(id)
            yield* awaitWithTimeout(Fiber.await(tour), "le tour arrêté ne finit pas", DELAI)
            yield* pollWithTimeout(
              permission.list().pipe(Effect.map((liste) => liste.length === 0 || undefined)),
              "la demande d'accord reste ouverte après « Arrêter »",
            )
            const tardif = yield* Effect.exit(
              permission.reply({ requestID: carte.id, reply: "once", interactive: true }),
            )
            expect(Exit.isFailure(tardif)).toBe(true)
            expect(vues).toEqual([{ carte: carte.id, reponse: "reject" }])
            expect(existsSync(path.join(dir, "temoin-arret"))).toBe(false)
            expect(yield* llm.calls).toBe(1)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "la carte d'un agent envoyé par le travail arrêté se referme aussi",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const llm = yield* TestLLMServer
            const permission = yield* Permission.Service
            yield* llm.push(
              reply().tool("task", { description: "Aide", prompt: "AIDE", subagent_type: "general" }),
              toucher("temoin-aide"),
            )
            const { id, tour } = yield* demarrer("PARENT")
            const carte = yield* laCarte("temoin-aide")
            expect(carte.sessionID).not.toBe(id)

            yield* (yield* SessionPrompt.Service).cancel(id)
            yield* awaitWithTimeout(Fiber.await(tour), "le tour arrêté ne finit pas", DELAI)
            yield* pollWithTimeout(
              permission.list().pipe(Effect.map((liste) => liste.length === 0 || undefined)),
              "la demande d'accord de l'agent envoyé reste ouverte",
            )
            expect(existsSync(path.join(dir, "temoin-aide"))).toBe(false)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "la carte d'une autre conversation reste ouverte et sert encore",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const llm = yield* TestLLMServer
            const permission = yield* Permission.Service
            const vues = yield* fermetures()
            yield* llm.push(toucher("temoin-un"))
            const une = yield* demarrer("UNE")
            const premiere = yield* laCarte("temoin-un")
            yield* llm.push(toucher("temoin-deux"), reply().text("FINI").stop())
            const autre = yield* demarrer("AUTRE")
            const seconde = yield* laCarte("temoin-deux")

            yield* (yield* SessionPrompt.Service).cancel(une.id)
            yield* awaitWithTimeout(Fiber.await(une.tour), "le tour arrêté ne finit pas", DELAI)
            yield* pollWithTimeout(
              permission.list().pipe(Effect.map((liste) => liste.length === 1 || undefined)),
              "la carte du travail arrêté reste ouverte",
            )
            expect((yield* permission.list()).map((carte) => carte.id)).toEqual([seconde.id])
            yield* permission.reply({ requestID: seconde.id, reply: "once", interactive: true })
            yield* awaitWithTimeout(Fiber.await(autre.tour), "l'autre conversation ne finit pas", DELAI)
            expect(existsSync(path.join(dir, "temoin-deux"))).toBe(true)
            expect(existsSync(path.join(dir, "temoin-un"))).toBe(false)
            expect(vues).toEqual([
              { carte: premiere.id, reponse: "reject" },
              { carte: seconde.id, reponse: "once" },
            ])
          }),
        { config },
      ),
    30000,
  )

  const demande = (sessionID: SessionID, signal: AbortSignal) => ({
    sessionID,
    permission: "bash",
    patterns: ["echo tard"],
    metadata: {},
    always: [],
    ruleset: [{ permission: "bash", pattern: "*", action: "ask" as const }],
    signal,
  })

  it.live(
    "déjà arrêté, un travail ne pose plus de carte",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const permission = yield* Permission.Service
            const { id } = yield* (yield* Session.Service).create({ title: "TARD" })
            const issue = yield* permission.ask(demande(id, AbortSignal.abort())).pipe(Effect.exit)
            expect(Exit.isFailure(issue)).toBe(true)
            expect(yield* permission.list()).toEqual([])
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "un arrêt qui tombe pendant que l'accord s'enregistre l'emporte",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const permission = yield* Permission.Service
            const { id } = yield* (yield* Session.Service).create({ title: "ENSEMBLE" })
            const travail = new AbortController()
            const attente = yield* permission.ask(demande(id, travail.signal)).pipe(Effect.forkScoped)
            const carte = yield* laCarte("echo tard")
            // L'accord est annoncé avant que l'agent ne l'apprenne : l'arrêt tombe entre les deux.
            const taire = yield* (yield* EventV2Bridge.Service).listen((event) =>
              Effect.sync(() => {
                if (event.type === Permission.Event.Replied.type) travail.abort()
              }),
            )
            yield* Effect.addFinalizer(() => taire)
            yield* permission.reply({ requestID: carte.id, reply: "once", interactive: true })
            expect(Exit.isFailure(yield* Fiber.await(attente))).toBe(true)
            expect(yield* permission.list()).toEqual([])
          }),
        { config },
      ),
    30000,
  )
})
