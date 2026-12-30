// kua : « Envoyer maintenant » pendant une mission (/goal) : l'outil coupé pour laisser passer mon message n'est pas un
// obstacle, la mission reprend après. Couture : la vraie commande /goal et la vraie file, face au faux fournisseur.
import { describe, expect } from "bun:test"
import path from "node:path"
import { Effect, Fiber } from "effect"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { Agent } from "@/agent/agent"
import { BackgroundJob } from "@/background/job"
import { Command } from "@/command"
import { EventV2Bridge } from "@/event-v2-bridge"
import { GoalState } from "@/kilocode/session/goal/state"
import { SessionDrain } from "@/kilocode/session/drain"
import { KiloSessionPromptQueue } from "@/kilocode/session/prompt-queue"
import { Wakeup } from "@/kilocode/wakeup"
import { envoyerMaintenant } from "@/kua/envoyer-maintenant"
import * as MCP from "@/mcp"
import { Permission } from "@/permission"
import { Question } from "@/question"
import { SessionPrompt } from "@/session/prompt"
import { SessionRunState } from "@/session/run-state"
import { MessageID } from "@/session/schema"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { TestInstance } from "../fixture/fixture"
import { awaitWithTimeout, pollWithTimeout, testEffect } from "../lib/effect"
import { reply, TestLLMServer } from "../lib/llm-server"

// Les mêmes services que les essais de Kilo sur les missions (test/kilocode/session/goal.test.ts).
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

describe("kua envoyer maintenant, mission", () => {
  it.instance(
    "un outil coupé par mon message ne met pas la mission en échec : elle reprend après ma réponse",
    Effect.gen(function* () {
      const llm = yield* TestLLMServer
      const instance = yield* TestInstance
      const sessions = yield* Session.Service
      const moteur = yield* SessionPrompt.Service
      const permission = yield* Permission.Service
      const modele = { name: "Test", tool_call: true, limit: { context: 100000, output: 10000 } }
      yield* (yield* FSUtil.Service).writeWithDirs(
        path.join(instance.directory, "opencode.json"),
        JSON.stringify({
          model: "test/test-model",
          small_model: "test/test-model",
          enabled_providers: ["test"],
          formatter: false,
          lsp: false,
          permission: { "*": "allow", bash: "ask" },
          provider: {
            test: {
              name: "Test",
              npm: "@ai-sdk/openai-compatible",
              options: { apiKey: "test-key", baseURL: llm.url },
              models: { "test-model": modele },
            },
          },
        }),
      )
      const session = yield* sessions.create({ title: "Mission" })
      yield* llm.push(
        reply().tool("bash", { command: "echo etape", description: "etape" }),
        reply().text("REPONSE_A_MON_MESSAGE").stop(),
        reply().tool("goal_report", { status: "complete", reason: "Tout est fait." }),
        reply().text("Fin").stop(),
      )
      yield* awaitWithTimeout(
        moteur.command({
          sessionID: session.id,
          command: "goal",
          arguments: "Finir le travail",
          agent: "code",
          model: "test/test-model",
        }),
        "la mission ne part pas",
        DELAI,
      )
      yield* pollWithTimeout(
        permission.list().pipe(Effect.map((liste) => liste.length > 0 || undefined)),
        "l'outil de la mission ne demande pas d'accord",
        DELAI,
      )
      const id = MessageID.ascending()
      const humain = yield* moteur
        .prompt({ sessionID: session.id, messageID: id, parts: [{ type: "text", text: "MON_MESSAGE" }] })
        .pipe(Effect.forkChild)
      yield* pollWithTimeout(
        Effect.sync(() => KiloSessionPromptQueue.snapshot(session.id).includes(id) || undefined),
        "mon message n'est pas en attente",
        DELAI,
      )

      expect(yield* envoyerMaintenant(session.id, id)).toBe(true)
      const reponse = yield* awaitWithTimeout(Fiber.join(humain), "mon message n'a pas de réponse", DELAI)
      expect(reponse.parts.some((p) => p.type === "text" && p.text === "REPONSE_A_MON_MESSAGE")).toBe(true)
      const fin = yield* pollWithTimeout(
        sessions.get(session.id).pipe(
          Effect.map(({ metadata }) => {
            const etat = GoalState.read(metadata)
            return etat?.active === false ? etat : undefined
          }),
        ),
        "la mission ne finit pas",
        DELAI,
      )
      expect(fin.status).toBe("complete")
      expect(yield* permission.list()).toEqual([])
    }),
    60000,
  )
})
