// kua_change: essai de Kua : pendant une surveillance, la carte sait déjà quelle commande tourne, donc peut l'arrêter.
import { describe, expect } from "bun:test"
import { Agent } from "@/agent/agent"
import { BackgroundProcess } from "@/kilocode/background-process"
import { BackgroundProcessTool } from "@/kilocode/tool/background-process"
import { MessageID, SessionID } from "@/session/schema"
import type { Tool } from "@/tool/tool"
import * as Truncate from "@/tool/truncate"
import { Effect, Layer } from "effect"
import { it } from "../lib/effect"

if (process.platform !== "win32") process.env.SHELL = "/bin/sh"

const agent: Agent.Info = { name: "code", mode: "primary", options: {}, permission: [] }
const services = Layer.mergeAll(
  Layer.succeed(
    Agent.Service,
    Agent.Service.of({
      get: () => Effect.succeed(agent),
      list: () => Effect.succeed([agent]),
      defaultInfo: () => Effect.succeed(agent),
      defaultAgent: () => Effect.succeed("code"),
      generate: () => Effect.succeed({ identifier: "code", whenToUse: "", systemPrompt: "" }),
    }),
  ),
  Layer.succeed(
    Truncate.Service,
    Truncate.Service.of({
      cleanup: () => Effect.void,
      write: () => Effect.succeed(""),
      output: (text) => Effect.succeed({ content: text, truncated: false }),
      limits: () => Effect.succeed({ maxLines: Truncate.MAX_LINES, maxBytes: Truncate.MAX_BYTES }),
    }),
  ),
)

describe("kua surveillance d'une commande", () => {
  for (const [nom, command] of [
    ["muette", "sleep 1"],
    ["qui écrit", "echo un; sleep 1; echo deux"],
  ]) {
    it.instance(
      `la carte d'une commande ${nom} porte son identifiant avant la fin`,
      () =>
        Effect.gen(function* () {
          const sessionID = SessionID.descending()
          const publies: Array<{ processID?: unknown; tourne: boolean }> = []
          const ctx: Tool.Context = {
            sessionID,
            messageID: MessageID.make("msg_surveillance"),
            callID: "call_surveillance",
            agent: "code",
            abort: new AbortController().signal,
            messages: [],
            metadata: (envoi) =>
              Effect.promise(async () => {
                const processID = envoi.metadata?.processID
                const vues = await BackgroundProcess.list({ sessionID })
                publies.push({ processID, tourne: vues.some((vue) => vue.id === processID && vue.status === "running") })
              }),
            ask: () => Effect.void,
          }
          const info = yield* BackgroundProcessTool.pipe(Effect.provide(services))
          const outil = yield* info.init()
          try {
            const fin = yield* outil.execute({ action: "monitor", command }, ctx)
            expect(publies[0]).toEqual({ processID: fin.metadata.processID, tourne: true })
            // Chaque envoi remplace le précédent : aucun ne doit perdre l'identifiant.
            expect(publies.filter((envoi) => envoi.processID !== fin.metadata.processID)).toEqual([])
          } finally {
            yield* Effect.promise(() => BackgroundProcess.stopSession(sessionID))
          }
        }),
      30_000,
    )
  }
})
