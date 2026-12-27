import { BackgroundProcess } from "@/kilocode/background-process"
import { Tool } from "@/tool/tool"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { containsPath } from "@/project/instance-context"
import { InstanceState } from "@/effect/instance-state"
import { KiloSession } from "@/kilocode/session"
import { pourLeModele } from "@/kua/consignes-modele" // kua_change: textes de Kilo tels que Kua les envoie
import { SessionID } from "@/session/schema"
import { PositiveInt } from "@opencode-ai/core/schema"
import { Effect, Schema } from "effect"
import { enabled as sandboxed } from "@kilocode/sandbox"
import DESCRIPTION from "./background-process.txt"
import path from "path"
// kua_change: start - M12a, M12c-b1
import { avecAideDeFond, dansUnBac, demanderLesFichiers, lancer } from "@/kua/arriere-plan"
import { LieuxCourants } from "@/kua/bac"
import { bacDuProcessus } from "@/kua/bac-arriere-plan"
import { questionDeLaCommande } from "@/kua/bac-clic"
import { consignesDeLArrierePlan } from "@/kua/bac-consignes"
import { parametresDuFond } from "@/kua/bac-sortie"
import { ligneEntiere, motifsDe, proposesEnFond } from "@/kua/sans-carte"
import { lireLigne } from "@/tool/shell"
// kua_change: end

const Action = Schema.Literals(["start", "monitor", "list", "status", "logs", "stop", "restart"])
type Action = Schema.Schema.Type<typeof Action>

const MONITOR_LINES = 200
const MONITOR_LINES_MIN = 1
const MONITOR_LINES_MAX = 1_000
const MONITOR_TIMEOUT_MS = 120_000
const MONITOR_TIMEOUT_MIN_MS = 5_000
const MONITOR_TIMEOUT_MAX_MS = 600_000
const MONITOR_POLL_MS = 200

const STOPPED: readonly BackgroundProcess.Status[] = ["exited", "failed", "stopped", "stopping"]

export const Params = Schema.Struct({
  action: Action.annotate({ description: "Operation to perform" }),
  command: Schema.optional(Schema.String).annotate({
    description: "Required for start and monitor. Command to run as a tracked background process.",
  }),
  id: Schema.optional(BackgroundProcess.ID.annotate({ description: "Required for status, logs, stop, and restart" })),
  workdir: Schema.optional(Schema.String).annotate({
    description: "Working directory for start and monitor. Defaults to the project directory.",
  }),
  description: Schema.optional(Schema.String).annotate({ description: "Short label shown in the sidebar" }),
  ready: Schema.optional(BackgroundProcess.Ready).annotate({
    description: "Optional readiness probe for start and monitor",
  }),
  lines: Schema.optional(PositiveInt).annotate({
    description: `For monitor: maximum output lines to capture (default ${MONITOR_LINES}, clamped to ${MONITOR_LINES_MIN}..${MONITOR_LINES_MAX})`,
  }),
  timeout: Schema.optional(PositiveInt).annotate({
    description: `For monitor: wall-time cap in milliseconds (default ${MONITOR_TIMEOUT_MS}, clamped to ${MONITOR_TIMEOUT_MIN_MS}..${MONITOR_TIMEOUT_MAX_MS})`,
  }),
  inherit: Schema.optional(Schema.Boolean).annotate({
    description: "For subagents only: transfer the process to the parent session when this session ends",
  }),
  persistent: Schema.optional(Schema.Boolean).annotate({
    description: pourLeModele("Keep the process running and manageable after the session or Kilo exits"), // kua_change: sans Kilo
  }),
}).check(
  Schema.makeFilter(
    (params: {
      action: Action
      command?: string
      id?: BackgroundProcess.ID
      inherit?: boolean
      persistent?: boolean
    }) => {
      if (params.action === "start") {
        if (params.inherit && params.persistent) return "inherit and persistent cannot be combined"
        if (params.command?.trim()) return undefined
        return "command is required when action is start"
      }
      if (params.inherit || params.persistent) return "inherit and persistent are only valid when action is start"
      if (params.action === "monitor") {
        if (params.command?.trim()) return undefined
        return "command is required when action is monitor"
      }
      if (params.action === "list") return undefined
      if (params.id) return undefined
      return "id is required when action is status, logs, stop, or restart"
    },
  ),
)
export type Params = Schema.Schema.Type<typeof Params>

type Reason = "exit" | "lines" | "time"

type Meta = {
  processID?: BackgroundProcess.ID
  status?: BackgroundProcess.Status
  count?: number
  output?: string
  reason?: Reason
  lines?: number
}

function title(info: BackgroundProcess.Info) {
  return info.description ?? info.command
}

function last(text: string) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean)
  return lines.at(-1) ?? ""
}

function format(info: BackgroundProcess.Info) {
  return [
    `id: ${info.id}`,
    `status: ${info.status}`,
    info.pid ? `pid: ${info.pid}` : undefined,
    `cwd: ${info.cwd}`,
    `command: ${info.command}`,
    `lifetime: ${info.lifetime}`,
    last(info.output) ? `last_output: ${last(info.output)}` : undefined,
  ]
    .filter(Boolean)
    .join("\n")
}

function invalid(action: Action, message: string) {
  return {
    title: "Invalid background process input",
    output: `${message} for action: ${action}`,
    metadata: {},
  }
}

function missing(id: BackgroundProcess.ID) {
  return {
    title: "Background process not found",
    output: `Background process not found: ${id}`,
    metadata: { processID: id },
  }
}

function pattern(ready?: BackgroundProcess.Ready) {
  if (!ready?.pattern) return
  try {
    new RegExp(ready.pattern)
  } catch (err) {
    return `Invalid ready pattern: ${err instanceof Error ? err.message : String(err)}`
  }
}

function clamp(value: number | undefined, min: number, max: number, fallback: number) {
  if (value == null) return fallback
  if (value < min) return min
  if (value > max) return max
  return value
}

/** Keep at most the last `limit` lines of the process output. */
function capture(text: string, limit: number) {
  const rows = text.replace(/\r\n/g, "\n").split("\n")
  if (rows.at(-1) === "") rows.pop()
  const total = rows.length
  return {
    output: total > limit ? rows.slice(total - limit).join("\n") : rows.join("\n"),
    lines: total < limit ? total : limit,
    reached: total >= limit,
  }
}

function trailer(
  reason: Reason,
  status: BackgroundProcess.Status,
  id: BackgroundProcess.ID,
  cap: number,
  timeout: number,
) {
  const detail =
    reason === "exit"
      ? `process ${status}`
      : reason === "lines"
        ? `reached the ${cap}-line cap; the process is still running`
        : `reached the ${timeout} ms wall-time cap; the process is still running`
  return [
    `[monitor stopped: ${detail}]`,
    `process id: ${id}`,
    `Use this tool with action "logs", "status", or "stop" to follow up.`,
  ].join("\n")
}

function monitor(params: Params, ctx: Tool.Context<Meta>, info: BackgroundProcess.Info) {
  const cap = clamp(params.lines, MONITOR_LINES_MIN, MONITOR_LINES_MAX, MONITOR_LINES)
  const timeout = clamp(params.timeout, MONITOR_TIMEOUT_MIN_MS, MONITOR_TIMEOUT_MAX_MS, MONITOR_TIMEOUT_MS)
  const deadline = Date.now() + timeout
  return Effect.gen(function* () {
    // kua_change: sans l'identifiant dès le début, la carte ne peut pas arrêter la commande qu'elle surveille
    yield* ctx.metadata({ metadata: { processID: info.id } })
    let pushed = ""
    const outcome = yield* Effect.raceFirst(
      Effect.gen(function* () {
        while (true) {
          const current = yield* Effect.promise(() => BackgroundProcess.get(info.id))
          const status = current?.status ?? "stopped"
          const captured = capture(current?.output ?? "", cap)
          if (captured.output !== pushed) {
            pushed = captured.output
            yield* ctx.metadata({ metadata: { processID: info.id, output: pushed } }) // kua_change: processID
          }
          const reason: Reason | undefined = !current
            ? "exit"
            : STOPPED.includes(status)
              ? "exit"
              : captured.reached
                ? "lines"
                : Date.now() >= deadline
                  ? "time"
                  : undefined
          if (reason) return { reason, status, lines: captured.lines, output: captured.output }
          yield* Effect.sleep(`${MONITOR_POLL_MS} millis`)
        }
      }).pipe(Effect.map((result) => ({ kind: "stopped" as const, result }))),
      Effect.callback<{ kind: "abort" }>((resume) => {
        const abort = () => resume(Effect.succeed({ kind: "abort" as const }))
        if (ctx.abort.aborted) return abort()
        ctx.abort.addEventListener("abort", abort, { once: true })
        return Effect.sync(() => ctx.abort.removeEventListener("abort", abort))
      }),
    )
    if (outcome.kind === "abort") return yield* Effect.interrupt
    const { reason, status, lines, output } = outcome.result
    const note = trailer(reason, status, info.id, cap, timeout)
    return {
      title: `Monitor: ${title(info)}`,
      output: output ? `${output}\n\n${note}` : note,
      metadata: { processID: info.id, status, reason, lines },
    }
  })
}

// kua_change: M12c-b1, a function: `restart` asks it again
const askDirectory = Effect.fn("BackgroundProcessTool.askDirectory")(function* (
  ctx: Tool.Context,
  command: string,
  cwd: string,
) {
  if (containsPath(cwd, yield* InstanceState.context)) return
  const pattern = process.platform === "win32" ? FSUtil.normalizePathPattern(path.join(cwd, "*")) : path.join(cwd, "*")
  yield* ctx.ask({
    permission: "external_directory",
    patterns: [pattern],
    always: [pattern],
    metadata: { command, access: "unknown" },
  })
})

// kua_change: start - M12c-c: one question for the line and each of its commands, none if Kua's closed sandbox holds it
const askCommand = Effect.fn("BackgroundProcessTool.askCommand")(function* (
  ctx: Tool.Context,
  command: string,
  metadata: Record<string, unknown>,
) {
  const demande = {
    permission: "bash",
    patterns: [command],
    always: [command.split(/\s+/, 1)[0] + " *"],
    metadata: { command, ...metadata, backgroundProcess: true },
    ligne: command, // a written rule is compared with the whole line, sandbox or not
  }
  const lue = yield* lireLigne(command)
  const always = proposesEnFond(lue, demande.always[0]!)
  // Without Kua's sandbox nothing is attested, but each command is still judged: `git log *` does not allow what follows it
  if (!(yield* bacDuProcessus))
    return yield* ctx.ask({ ...demande, patterns: [...new Set([command, ...motifsDe(lue)])], always })
  const ligne = ligneEntiere(lue)
  yield* ctx.ask(yield* questionDeLaCommande(ctx.extra, ligne, { ...demande, always }))
})
// kua_change: end

// kua_change: start - M12c-b1: a new launch, judged on its own: the same questions as starting it, today's sandbox,
// closed without a click for this call
function restart(params: Params, ctx: Tool.Context<Meta>, found: BackgroundProcess.Info) {
  const programme = { commande: found.command, dossier: found.cwd }
  return Effect.gen(function* () {
    const inside = (yield* Effect.promise(() => BackgroundProcess.protection(found.id))) !== undefined
    return yield* dansUnBac(
      inside,
      Effect.gen(function* () {
        // Without a Kua sandbox, each command of the line is judged as when starting it; only the folders are not asked about.
        if (yield* bacDuProcessus) yield* askDirectory(ctx, found.command, found.cwd)
        const persistant = found.lifetime === "persistent"
        if (!(yield* demanderLesFichiers(ctx, params, { ...programme, persistant })))
          yield* askCommand(ctx, found.command, { description: found.description, action: "restart" })
        return yield* lancer(ctx, programme, (place) => BackgroundProcess.restart(found.id, place))
      }),
    )
  }).pipe(Effect.orDie)
}
// kua_change: end

export const BackgroundProcessTool = Tool.define<typeof Params, Meta, never, "background_process">(
  "background_process",
  // kua_change: start - M12c-b1, `personal_files` only where Kua's sandbox applies
  Effect.gen(function* () {
    const lieux = yield* LieuxCourants
    return {
    description: consignesDeLArrierePlan(DESCRIPTION, lieux),
    parameters: parametresDuFond(Params, lieux),
    execute: (params: Params, ctx: Tool.Context<Meta>) =>
      // kua_change: end
      Effect.gen(function* () {
        if (params.action === "list") {
          const list = yield* Effect.promise(() => BackgroundProcess.list({ sessionID: ctx.sessionID }))
          return {
            title: "Background processes",
            output: list.length
              ? list.map(format).join("\n\n")
              : "No background processes are available for this session.",
            metadata: { count: list.length },
          }
        }

        const bac = yield* bacDuProcessus // kua_change: M12a
        if (
          (params.action === "start" || params.action === "monitor" || params.action === "restart") &&
          (yield* sandboxed) &&
          !bac // kua_change: M12a, a Kua sandbox also holds the background processes
        ) {
          return invalid(params.action, "Background processes are unavailable while the sandbox is enabled")
        }

        if (params.action !== "start" && params.action !== "monitor") {
          const id = params.id
          if (!id) return invalid(params.action, "Missing id")
          const found = yield* Effect.promise(() => BackgroundProcess.get(id))
          if (!found || (found.sessionID !== ctx.sessionID && found.lifetime !== "persistent")) return missing(id)
          if (params.action === "logs") {
            const logs = yield* Effect.promise(() => BackgroundProcess.logs(id))
            if (!logs) return missing(id)
            // kua_change: M12c-b1, avecAideDeFond
            return yield* avecAideDeFond(id, {
              title: `Logs: ${title(found)}`,
              output: logs.output || "(no output)",
              metadata: { processID: found.id, status: found.status },
            })
          }
          const info =
            params.action === "stop"
              ? yield* Effect.promise(() => BackgroundProcess.stop(id))
              : params.action === "restart"
                ? yield* restart(params, ctx, found) // kua_change: M12c-b1
                : found
          if (!info) return missing(id)
          const result = {
            title: `${params.action}: ${title(info)}`,
            output: format(info),
            metadata: { processID: info.id, status: info.status },
          }
          return params.action === "stop" ? result : yield* avecAideDeFond(id, result) // kua_change: M12c-b1
        }

        const command = params.command?.trim()
        if (!command) return invalid(params.action, "Missing command")
        const parent = params.inherit ? KiloSession.resolveParent(ctx.sessionID) : undefined
        const parentID = parent ? SessionID.make(parent) : undefined
        if (params.inherit && !parentID) return invalid(params.action, "inherit requires a subagent session")
        const err = pattern(params.ready)
        if (err) return invalid(params.action, err)
        const inst = yield* InstanceState.context
        const cwd = path.resolve(inst.directory, params.workdir ?? inst.directory)
        yield* askDirectory(ctx, command, cwd) // kua_change: M12c-b1
        // kua_change: start - M12c-b1: one question, the wider one
        const programme = { commande: command, dossier: cwd }
        const persistant = params.persistent === true
        if (!(yield* demanderLesFichiers(ctx, params, { ...programme, persistant })))
          yield* askCommand(ctx, command, { description: params.description, action: "start" }) // M12c-c
        // kua_change: end

        // kua_change: M12c-b1, in the sandbox that this very call deserves
        const info = yield* lancer(ctx, programme, (place) =>
          BackgroundProcess.start(
            {
            sessionID: ctx.sessionID,
            command,
            cwd,
            description: params.description,
            ready: params.ready,
            lifetime: params.persistent ? "persistent" : params.inherit ? "parent" : "session",
            parentID,
            },
            place, // kua_change: M12c-b1
          ),
        ).pipe(Effect.orDie)
        // kua_change: start - M12c-b1, avecAideDeFond
        if (params.action === "monitor") return yield* avecAideDeFond(info.id, yield* monitor(params, ctx, info))
        return yield* avecAideDeFond(info.id, {
          title: `Started: ${title(info)}`,
          output: format(info),
          metadata: { processID: info.id, status: info.status },
        })
        // kua_change: end
      }),
    }
  }), // kua_change: M12c-b1
)
