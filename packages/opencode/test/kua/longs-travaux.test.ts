// kua : un long travail résume sa mémoire autant de fois qu'il le faut. Vu avec un vrai modèle le 28/12/2026 : au quatrième
// résumé d'une même demande, le moteur s'arrêtait sur une erreur alors que le travail avançait. Couture : la vraie boucle du
// moteur (SessionPrompt.prompt) face au faux fournisseur de test, dont `usage` dit la mémoire pleine.
import { describe, expect } from "bun:test"
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { KiloSessionPrompt } from "@/kilocode/session/prompt"
import { Permission } from "@/permission"
import { SessionCompaction } from "@/session/compaction"
import { SessionPrompt } from "@/session/prompt"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { testEffect } from "../lib/effect"
import { reply, TestLLMServer } from "../lib/llm-server"

const DE_SUITE = KiloSessionPrompt.MAX_COMPACTION_ATTEMPTS
const PLEINE = { input: 95_000, output: 100 }
const COURTE = { input: 5_000, output: 100 }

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
      models: { "test-model": { name: "Test", limit: { context: 100_000, output: 10_000 } } },
      options: { apiKey: "test-key", baseURL: url },
    },
  },
})

const ecrire = (dir: string, nom: string, usage: typeof PLEINE) =>
  reply().tool("write", { filePath: path.join(dir, nom), content: nom }).usage(usage)
const relire = (dir: string, usage: typeof PLEINE, offset = 1) =>
  reply().tool("read", { filePath: path.join(dir, "gros.txt"), offset }).usage(usage)
/** La même liste de tâches, dite autrement à chaque fois. */
const relister = (n: number) =>
  reply()
    .tool("todowrite", { todos: [{ content: `reprendre, ${n}`, status: "in_progress", priority: "high" }] })
    .usage(COURTE)
const resume = () => reply().text("RESUME").usage(COURTE).stop()

/** Une seule demande, jusqu'à ce que le moteur rende la main. */
const jouer = Effect.fn(function* (reponses: readonly ReturnType<typeof reply>[]) {
  const llm = yield* TestLLMServer
  const sessions = yield* Session.Service
  const session = yield* sessions.create({ title: "Longue" })
  for (const une of reponses) yield* llm.push(une)
  const fin = yield* (yield* SessionPrompt.Service).prompt({
    sessionID: session.id,
    parts: [{ type: "text", text: "DEMANDE" }],
  })
  const messages = yield* sessions.messages({ sessionID: session.id })
  return {
    fin: fin.info.role === "assistant" ? fin.info.finish : undefined,
    resumes: messages.filter(({ info }) => info.role === "assistant" && info.summary).length,
    erreurs: messages.flatMap(({ info }) => (info.role === "assistant" && info.error ? [info.error.name] : [])),
  }
})

describe("kua longs travaux", () => {
  it.live(
    "le travail avance entre deux résumés : il va au bout, quel que soit leur nombre",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const tours = Array.from({ length: DE_SUITE + 2 }, (_, n) => n)
            const vu = yield* jouer([
              ...tours.flatMap((n) => [
                ecrire(dir, `plein-${n}.txt`, PLEINE),
                resume(),
                ecrire(dir, `apres-${n}.txt`, COURTE),
              ]),
              reply().text("FINI").usage(COURTE).stop(),
            ])
            expect(vu).toEqual({ fin: "stop", resumes: tours.length, erreurs: [] })
            for (const n of tours) expect(existsSync(path.join(dir, `apres-${n}.txt`))).toBe(true)
          }),
        { config },
      ),
    60000,
  )

  it.live(
    "les résumés ne libèrent rien : le moteur s'arrête et le dit, au lieu de payer sans fin",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const vu = yield* jouer(
              Array.from({ length: DE_SUITE + 3 }, (_, n) => [ecrire(dir, `plein-${n}.txt`, PLEINE), resume()]).flat(),
            )
            expect(vu.resumes).toBe(DE_SUITE)
            expect(vu.erreurs).toEqual(["ContextOverflowError"])
          }),
        { config },
      ),
    60000,
  )

  it.live(
    "le même geste refait après chaque résumé n'est pas une avance : le moteur s'arrête et le dit",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            writeFileSync(path.join(dir, "gros.txt"), "contenu")
            const vu = yield* jouer([
              ...Array.from({ length: DE_SUITE + 3 }, () => [
                relire(dir, COURTE),
                relire(dir, PLEINE),
                resume(),
              ]).flat(),
              reply().text("FINI").usage(COURTE).stop(),
            ])
            expect(vu.resumes).toBe(DE_SUITE)
            expect(vu.erreurs).toEqual(["ContextOverflowError"])
          }),
        { config },
      ),
    60000,
  )

  it.live(
    "une liste reformulée et le même fichier relu ailleurs ne sont pas une avance non plus",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const tours = Array.from({ length: DE_SUITE + 3 }, (_, n) => n)
            writeFileSync(path.join(dir, "gros.txt"), tours.map((n) => `ligne ${n}`).join("\n"))
            const vu = yield* jouer([
              ...tours.flatMap((n) => [relister(n), relire(dir, COURTE, n + 1), relire(dir, PLEINE, n + 1), resume()]),
              reply().text("FINI").usage(COURTE).stop(),
            ])
            expect(vu.resumes).toBe(DE_SUITE)
            expect(vu.erreurs).toEqual(["ContextOverflowError"])
          }),
        { config },
      ),
    60000,
  )
})
