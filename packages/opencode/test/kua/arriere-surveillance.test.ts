// kua_change: essai de Kua : pendant une surveillance, la carte sait déjà quelle commande tourne, donc peut l'arrêter.
// Et une commande de l'arrière-plan ne se relance qu'avec l'accord qu'il a fallu pour la lancer.
import { describe, expect } from "bun:test"
import { Agent } from "@/agent/agent"
import { BackgroundProcess } from "@/kilocode/background-process"
import { BackgroundProcessTool } from "@/kilocode/tool/background-process"
import { MessageID, SessionID } from "@/session/schema"
import type { Tool } from "@/tool/tool"
import * as Truncate from "@/tool/truncate"
import { Effect, Exit, Layer } from "effect"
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
  it.instance(
    "relancer demande le même accord que lancer ; refusé, rien n'est relancé",
    () =>
      Effect.gen(function* () {
        const sessionID = SessionID.descending()
        const demandes: { permission: string; patterns: readonly string[]; always: readonly string[] }[] = []
        const ctx: Tool.Context = {
          sessionID,
          messageID: MessageID.make("msg_relance"),
          callID: "call_relance",
          agent: "code",
          abort: new AbortController().signal,
          messages: [],
          metadata: () => Effect.void,
          ask: ({ permission, patterns, always }) =>
            Effect.suspend(() => {
              demandes.push({ permission, patterns, always })
              return demandes.length === 1 ? Effect.void : Effect.die(new Error("refusé"))
            }),
        }
        const info = yield* BackgroundProcessTool.pipe(Effect.provide(services))
        const outil = yield* info.init()
        try {
          const { metadata } = yield* outil.execute({ action: "start", command: "sleep 30" }, ctx)
          const id = BackgroundProcess.ID.make(String(metadata.processID))
          const avant = yield* Effect.promise(() => BackgroundProcess.get(id))
          const relance = yield* Effect.exit(outil.execute({ action: "restart", id }, ctx))
          expect(Exit.isFailure(relance)).toBe(true)
          expect(demandes).toEqual([demandes[0]!, demandes[0]!])
          expect((yield* Effect.promise(() => BackgroundProcess.get(id)))?.pid).toBe(avant?.pid)
        } finally {
          yield* Effect.promise(() => BackgroundProcess.stopSession(sessionID))
        }
      }),
    30_000,
  )
})
