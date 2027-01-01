// kua : une tâche répétée dépense pendant des jours, sans personne : elle attend l'accord de l'utilisateur. Coutures : le
// vrai service de conversation face au faux modèle, la demande lue et la réponse donnée par `Permission`, comme à l'écran.
import path from "node:path"
import { describe, expect } from "bun:test"
import { Effect, Fiber } from "effect"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { Agent } from "@/agent/agent"
import { BackgroundJob } from "@/background/job"
import { Command } from "@/command"
import { EventV2Bridge } from "@/event-v2-bridge"
import { SessionDrain } from "@/kilocode/session/drain"
import { Wakeup } from "@/kilocode/wakeup"
import * as MCP from "@/mcp"
import { Permission } from "@/permission"
import { Question } from "@/question"
import { SessionPrompt } from "@/session/prompt"
import { SessionRunState } from "@/session/run-state"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { TestInstance } from "../fixture/fixture"
import { awaitWithTimeout, pollWithTimeout, testEffect } from "../lib/effect"
import { reply, TestLLMServer } from "../lib/llm-server"

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
      Session.node,
      SessionProjector.node,
      SessionStatus.node,
      SessionRunState.node,
      SessionDrain.node,
      Agent.node,
      MCP.node,
      BackgroundJob.node,
      Command.node,
      EventV2Bridge.node,
      Permission.node,
      Question.node,
      FSUtil.node,
      Wakeup.node,
      LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] }),
    ]),
  ),
)

const DELAI = "15 seconds"
const TACHE = "Relire les journaux"

// Chaque semaine, dans trois jours : la tâche ne peut pas se déclencher pendant l'essai.
const dans3Jours = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
const HORAIRE = `0 ${dans3Jours.getHours()} * * ${dans3Jours.getDay()}`

/** Un projet, une conversation, et l'agent qui demande la tâche répétée. `reglages` va dans le fichier du projet. */
const demander = Effect.fnUntraced(function* (reglages: { permission?: { cron_create: "allow" } } = {}) {
  const llm = yield* TestLLMServer
  const fs = yield* FSUtil.Service
  const instance = yield* TestInstance
  yield* fs.writeWithDirs(
    path.join(instance.directory, "opencode.json"),
    JSON.stringify({
      model: "test/test-model",
      small_model: "test/test-model",
      enabled_providers: ["test"],
      formatter: false,
      lsp: false,
      ...reglages,
      provider: {
        test: {
          name: "Test",
          npm: "@ai-sdk/openai-compatible",
          options: { apiKey: "test-key", baseURL: llm.url },
          models: { "test-model": { name: "Test Model", tool_call: true, limit: { context: 100000, output: 10000 } } },
        },
      },
    }),
  )
  const sessions = yield* Session.Service
  const prompt = yield* SessionPrompt.Service
  const permissions = yield* Permission.Service
  const wake = yield* Wakeup.Service
  // Un titre donné : le moteur n'en demande pas un au modèle.
  const session = yield* sessions.create({ title: "Tâche répétée" })
  yield* llm.push(reply().tool("cron_create", { cron: HORAIRE, prompt: TACHE }), reply().text("Fini").stop())
  const tour = yield* prompt
    .prompt({ sessionID: session.id, parts: [{ type: "text", text: "Programme la relecture chaque semaine" }] })
    .pipe(Effect.forkScoped)
  const carte = yield* pollWithTimeout(
    permissions
      .list()
      .pipe(
        Effect.map((liste) => liste.find((item) => item.sessionID === session.id && item.permission === "cron_create")),
      ),
    "aucune demande d'accord pour la tâche répétée",
    DELAI,
  )
  const taches = wake
    .cronList({ sessionID: session.id })
    .pipe(Effect.map((liste) => liste.map((tache) => tache.schedule)))
  /** Répond à la carte, attend la fin du tour, et rend l'état de l'appel de l'outil. */
  const repondre = Effect.fnUntraced(function* (reponse: "once" | "reject") {
    yield* permissions.reply({ requestID: carte.id, reply: reponse, interactive: true })
    yield* awaitWithTimeout(Fiber.join(tour), "le tour ne finit pas après la réponse", DELAI)
    return (yield* sessions.messages({ sessionID: session.id }))
      .flatMap((message) => message.parts)
      .flatMap((part) => (part.type === "tool" && part.tool === "cron_create" ? [part.state.status] : []))
  })
  return { carte, taches, repondre }
})

describe("kua accord avant une tâche répétée", () => {
  it.instance(
    "la demande paraît, et rien n'est programmé tant que personne n'a répondu",
    Effect.gen(function* () {
      const essai = yield* demander()
      expect(essai.carte.patterns).toEqual([HORAIRE])
      expect(yield* essai.taches).toEqual([])
    }),
    30_000,
  )

  it.instance(
    "accord refusé : aucune tâche",
    Effect.gen(function* () {
      const essai = yield* demander()
      expect(yield* essai.repondre("reject")).toEqual(["error"])
      expect(yield* essai.taches).toEqual([])
    }),
    30_000,
  )

  it.instance(
    "accord donné une fois : une tâche, une seule",
    Effect.gen(function* () {
      const essai = yield* demander()
      expect(yield* essai.repondre("once")).toEqual(["completed"])
      expect(yield* essai.taches).toEqual([HORAIRE])
    }),
    30_000,
  )

  it.instance(
    "un projet qui l'autorise dans son fichier ne supprime pas la demande",
    Effect.gen(function* () {
      // Sans carte, `demander` échoue : c'est la vérification.
      const essai = yield* demander({ permission: { cron_create: "allow" } })
      expect(essai.carte.patterns).toEqual([HORAIRE])
      expect(yield* essai.taches).toEqual([])
    }),
    30_000,
  )
})
