import { BusEvent } from "@/bus/bus-event"
import { SessionID } from "@/session/schema"
import { NonNegativeInt } from "@opencode-ai/core/schema"
import { Schema } from "effect"

export const RequestID = Schema.String.pipe(Schema.brand("NotebookRequestID")).annotate({
  identifier: "NotebookRequestID",
})
export type RequestID = Schema.Schema.Type<typeof RequestID>

export const Path = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(4096),
  Schema.makeFilter((value: string) =>
    value.includes("\0")
      ? "Notebook path must be a request-directory-relative path or an absolute path inside the request directory"
      : undefined,
  ),
).annotate({
  description:
    "Notebook path relative to the request directory, or an absolute path that resolves inside the request directory",
})
const Source = Schema.String.check(Schema.isMaxLength(200_000))
const Text = Schema.String.check(Schema.isMaxLength(100_000))
const Revision = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)).annotate({
  description: "Opaque notebook content revision; pass it back unchanged and do not parse or increment it",
})
const Index = NonNegativeInt.annotate({ description: "Zero-based cell index" })

export const Output = Schema.Struct({
  mime: Schema.String.check(Schema.isMaxLength(200)),
  text: Schema.optional(Text),
  name: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
  message: Schema.optional(Schema.String.check(Schema.isMaxLength(10_000))),
  stack: Schema.optional(Schema.String.check(Schema.isMaxLength(50_000))),
  omitted: Schema.optional(Schema.Boolean),
  truncated: Schema.optional(Schema.Boolean),
}).annotate({ identifier: "NotebookOutput" })
export type Output = Schema.Schema.Type<typeof Output>

export const Cell = Schema.Struct({
  index: Index,
  kind: Schema.Literals(["code", "markdown"]),
  language: Schema.String.check(Schema.isMaxLength(200)),
  source: Source,
  execution: Schema.optional(
    Schema.Struct({
      order: Schema.optional(NonNegativeInt),
      success: Schema.optional(Schema.Boolean),
      started: Schema.optional(NonNegativeInt),
      ended: Schema.optional(NonNegativeInt),
    }),
  ),
  outputs: Schema.optional(Schema.Array(Output).check(Schema.isMaxLength(100))),
}).annotate({ identifier: "NotebookCell" })
export type Cell = Schema.Schema.Type<typeof Cell>

const Base = { id: RequestID, sessionID: SessionID, path: Path }
// kua_change: the real file that was judged; the host compares it before it reads or writes
const Target = { target: Schema.optional(Path) }

export const ReadRequest = Schema.Struct({
  ...Base,
  ...Target, // kua_change
  operation: Schema.Literal("read"),
  includeOutputs: Schema.Boolean,
}).annotate({ identifier: "NotebookReadRequest" })

const CellEdit = {
  kind: Schema.Literals(["code", "markdown"]),
  language: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  source: Source,
}

export const EditRequest = Schema.Struct({
  ...Base,
  ...Target, // kua_change
  operation: Schema.Literal("edit"),
  expectedRevision: Schema.optional(Revision).annotate({
    description: "Required for insert, replace, and delete; omitted for create, which has no prior revision",
  }),
  index: Index,
  edit: Schema.Union([
    Schema.Struct({ action: Schema.Literal("insert"), ...CellEdit }),
    Schema.Struct({ action: Schema.Literal("replace"), ...CellEdit }),
    Schema.Struct({ action: Schema.Literal("delete") }),
    Schema.Struct({ action: Schema.Literal("create") }),
  ]),
}).annotate({ identifier: "NotebookEditRequest" })

// kua_change: start - a cell is prepared (kernel ready, whole code read) before the card, then exactly that code is run
const Code = { language: Schema.String.check(Schema.isMaxLength(200)), source: Source }

export const PrepareRequest = Schema.Struct({
  ...Base,
  ...Target,
  operation: Schema.Literal("prepare"),
  expectedRevision: Revision,
  index: Index,
}).annotate({ identifier: "NotebookPrepareRequest" })
// kua_change: end

export const ExecuteRequest = Schema.Struct({
  ...Base,
  ...Target, // kua_change
  operation: Schema.Literal("execute"),
  expectedRevision: Revision,
  index: Index,
  approved: Schema.optional(Schema.Struct(Code)), // kua_change: the code shown on the card; the host runs nothing else
}).annotate({ identifier: "NotebookExecuteRequest" })

// kua_change: PrepareRequest
export const Request = Schema.Union([ReadRequest, EditRequest, PrepareRequest, ExecuteRequest]).annotate({
  identifier: "NotebookRequest",
})
export type Request = Schema.Schema.Type<typeof Request>

export const ReadResult = Schema.Struct({
  operation: Schema.Literal("read"),
  path: Path,
  requestPath: Path,
  revision: Revision,
  cells: Schema.Array(Cell).check(Schema.isMaxLength(2_000)),
  truncated: Schema.optional(Schema.Boolean),
})
  .check(
    Schema.makeFilter((value) =>
      JSON.stringify(value).length <= 2_000_000 ? undefined : "Notebook read result exceeds the aggregate output limit",
    ),
  )
  .annotate({ identifier: "NotebookReadResult" })

const Save = Schema.Literals(["saved", "kept_unsaved", "earlier_unsaved", "failed", "closed", "moved"]) // kua_change

export const EditResult = Schema.Struct({
  operation: Schema.Literal("edit"),
  path: Path,
  requestPath: Path,
  revision: Revision,
  index: Index,
  action: Schema.Literals(["insert", "replace", "delete", "create"]),
  cell: Schema.optional(Cell),
  // kua_change: start - what happened to the file, and whether the replaced cell kept its former outputs
  save: Schema.optional(Save),
  keptOutputs: Schema.optional(Schema.Boolean),
  // kua_change: end
}).annotate({ identifier: "NotebookEditResult" })

// kua_change: start
export const PrepareResult = Schema.Struct({
  operation: Schema.Literal("prepare"),
  path: Path,
  requestPath: Path,
  revision: Revision,
  index: Index,
  ...Code,
  kernel: Schema.Literal("ready"),
}).annotate({ identifier: "NotebookPrepareResult" })
// kua_change: end

export const ExecuteResult = Schema.Struct({
  operation: Schema.Literal("execute"),
  path: Path,
  requestPath: Path,
  revision: Revision,
  index: Index,
  // kua_change: start - without a verdict of the kernel the outcome is unknown, never a success; and what became of the file
  status: Schema.Literals(["success", "error", "unknown"]),
  reason: Schema.optional(
    Schema.Literals(["not_started", "abandoned", "still_running", "closed", "changed", "no_verdict"]),
  ),
  save: Schema.optional(Save),
  formatted: Schema.optional(Schema.Boolean), // a setting of the user formatted the cell right before it ran
  // kua_change: end
  outputs: Schema.Array(Output).check(Schema.isMaxLength(100)),
  truncated: Schema.optional(Schema.Boolean),
})
  .check(
    Schema.makeFilter((value) =>
      JSON.stringify(value).length <= 2_000_000
        ? undefined
        : "Notebook execution result exceeds the aggregate output limit",
    ),
  )
  .annotate({ identifier: "NotebookExecuteResult" })

// kua_change: PrepareResult
export const Result = Schema.Union([ReadResult, EditResult, PrepareResult, ExecuteResult]).annotate({
  identifier: "NotebookResult",
})
export type Result = Schema.Schema.Type<typeof Result>

export const ErrorCode = Schema.Literals([
  "already_exists",
  "cancelled",
  "closed",
  "disconnected",
  "execution_failed",
  "invalid_cell",
  "invalid_path",
  "no_kernel",
  "not_found",
  "stale_revision",
  "timeout",
  "unsupported",
])
export type ErrorCode = Schema.Schema.Type<typeof ErrorCode>

export const Failure = Schema.Struct({
  code: ErrorCode,
  message: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(10_000)),
  path: Schema.optional(Path),
  index: Schema.optional(Index),
  currentRevision: Schema.optional(Revision),
}).annotate({ identifier: "NotebookFailure" })
export type Failure = Schema.Schema.Type<typeof Failure>

export const Event = {
  Requested: BusEvent.define("kilocode.notebook.requested", Request),
  Cancelled: BusEvent.define(
    "kilocode.notebook.cancelled",
    Schema.Struct({
      requestID: RequestID,
      sessionID: SessionID,
      reason: Schema.Literals(["cancelled", "disposed", "timeout"]),
    }),
  ),
}
