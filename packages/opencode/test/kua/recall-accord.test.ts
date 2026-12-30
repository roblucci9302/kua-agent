// kua : fouiller les anciennes conversations passe par les autorisations. Couture : l'outil tel que l'agent l'appelle, avec
// une réponse à la demande d'accord, et les règles d'origine de l'agent.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { PermissionV1 } from "@opencode-ai/core/v1/permission"
import { Agent } from "@/agent/agent"
import { AppRuntime } from "@/effect/app-runtime"
import { Permission } from "@/permission"
import { MessageID, SessionID } from "@/session/schema"
import { RecallTool } from "@/tool/recall"
import type { Tool } from "@/tool/tool"
import { resetDatabase } from "../fixture/db"
import { provideTestInstance, tmpdir } from "../fixture/fixture"

afterEach(async () => {
  await resetDatabase()
})

/** Une recherche de l'agent, et les demandes d'accord qu'elle a posées. */
async function chercher(directory: string, repondre: Effect.Effect<void>) {
  const demandes: { permission: string; patterns: readonly string[] }[] = []
  const ctx: Tool.Context = {
    sessionID: SessionID.make("ses_test"),
    messageID: MessageID.make("msg_test"),
    callID: "call_test",
    agent: "code",
    abort: AbortSignal.any([]),
    messages: [],
    metadata: () => Effect.void,
    ask: ({ permission, patterns }) =>
      Effect.sync(() => demandes.push({ permission, patterns })).pipe(Effect.andThen(repondre)),
  }
  const issue = await provideTestInstance({
    directory,
    fn: async () => {
      const tool = await AppRuntime.runPromise(RecallTool.pipe(Effect.flatMap((info) => info.init())))
      return AppRuntime.runPromiseExit(tool.execute({ mode: "search", query: "girafe" }, ctx))
    },
  })
  return { issue, demandes }
}

describe("kua recherche de l'agent dans les conversations", () => {
  test("elle demande l'accord avant de chercher", async () => {
    await using dossier = await tmpdir({ git: true })
    const { issue, demandes } = await chercher(dossier.path, Effect.void)
    expect(demandes).toEqual([{ permission: "recall", patterns: ["search"] }])
    expect(Exit.isSuccess(issue)).toBe(true)
  })

  test("refusée, elle ne cherche pas", async () => {
    await using dossier = await tmpdir({ git: true })
    const { issue } = await chercher(dossier.path, Effect.die(new PermissionV1.RejectedError()))
    expect(Exit.isFailure(issue)).toBe(true)
  })

  test("d'origine : libre dans ce projet, sur demande pour lire celle d'un autre", async () => {
    await using dossier = await tmpdir({ git: true })
    const regles = await provideTestInstance({
      directory: dossier.path,
      fn: async () => (await AppRuntime.runPromise(Agent.Service.use((agents) => agents.get("code"))))?.permission,
    })
    if (!regles) throw new Error("agent « code » absent")
    expect(Permission.evaluate("recall", "search", regles).action).toBe("allow")
    expect(Permission.evaluate("recall", "/un/autre/projet", regles).action).toBe("ask")
  })
})
