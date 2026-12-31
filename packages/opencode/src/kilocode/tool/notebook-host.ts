import { Notebook, HostError } from "@/kilocode/notebook/service"
import { Path } from "@/kilocode/notebook/protocol"
import { NonNegativeInt } from "@opencode-ai/core/schema"
import * as Tool from "@/tool/tool"
import { Effect, Schema } from "effect"
import { runner } from "./host"
// kua_change: start
import { assertWrite } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import { assertMutablePath } from "@/kilocode/agent-manager/protection"
import { refuserLecture } from "@/kua/bac"
import { phraseDEnregistrement, situer, SORTIES_GARDEES } from "@/kua/carnets"
import { executerLaCellule, raconterLExecution, titreDeLExecution } from "@/kua/carnets-executer"
import { gardeDeLAppel } from "@/kua/secrets"
import { masquerAvantDeCouper } from "@/kua/secrets-projet"
// kua_change: end

const Source = Schema.String.check(Schema.isMaxLength(200_000))
const Revision = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)).annotate({
  description: "Opaque content revision returned by notebook_read or the previous successful notebook_edit",
})
const Index = NonNegativeInt.annotate({ description: "Zero-based cell index" })
const LIMIT = 20_000

// kua_change: start - secrets are masked before the cut, which could otherwise leave the beginning of one
const render = Effect.fnUntraced(function* (value: unknown) {
  const whole = JSON.stringify(value, (key, item) => (key === "requestPath" ? undefined : item), 2)
  if (whole.length <= LIMIT) return whole
  const text = yield* masquerAvantDeCouper(whole)
  // kua_change: end
  const preview = text.slice(0, 3_000)
  return JSON.stringify(
    {
      truncated: true,
      omittedCharacters: text.length - preview.length,
      preview,
    },
    null,
    2,
  )
}) // kua_change

const run = runner(() => new HostError({ code: "cancelled", detail: "The notebook tool call was cancelled" }))

const ReadParams = Schema.Struct({
  path: Path,
  include_outputs: Schema.optional(Schema.Boolean).annotate({
    description: "Include bounded text and error outputs. Defaults to false.",
  }),
})

export const NotebookReadTool = Tool.define<
  typeof ReadParams,
  { path: string; revision: string },
  Notebook.Service,
  "notebook_read"
>(
  "notebook_read",
  Effect.gen(function* () {
    const notebook = yield* Notebook.Service
    return {
      description:
        // kua_change: names the two other tools
        "Read a live, possibly unsaved VS Code notebook using a request-directory-relative path or a safe absolute path inside that directory. Returns an opaque content revision for edits; outputs are omitted unless include_outputs is true. Use notebook_edit to create a notebook or change its cells, and notebook_execute to run one.",
      parameters: ReadParams,
      execute: (params, ctx) =>
        Effect.gen(function* () {
          // kua_change: start - the rules of `read`, on the file that is really read
          const lieu = situer(yield* InstanceState.context, params.path, false)
          yield* refuserLecture(lieu.cible)
          yield* ctx.ask({
            permission: "read",
            patterns: lieu.motifs,
            always: ["*"],
            metadata: { carnet: { outil: "notebook_read", path: params.path } },
          })
          // kua_change: end
          const result = yield* run(
            notebook.request({
              operation: "read",
              sessionID: ctx.sessionID,
              path: params.path,
              target: lieu.cible, // kua_change
              includeOutputs: params.include_outputs === true,
            }),
            ctx.abort,
          )
          if (result.operation !== "read")
            return yield* Effect.die(new Error("Notebook host returned the wrong result type"))
          return {
            title: `Notebook: ${params.path}`,
            output: yield* render(result), // kua_change
            metadata: { path: result.path, revision: result.revision },
          }
        }).pipe(Effect.orDie), // kua_change: a refusal is said like the ones of the other file tools
    }
  }),
)

const EditParams = Schema.Struct({
  path: Path,
  expected_revision: Schema.optional(Revision).annotate({
    description: "Required for insert, replace, and delete. Omit for create, which has no prior revision.",
  }),
  index: Schema.optional(Index).annotate({
    description: "Zero-based cell index. Required for insert, replace, and delete. Ignored for create.",
  }),
  action: Schema.Literals(["insert", "replace", "delete", "create"]).annotate({
    description:
      "insert and replace require kind and source; delete ignores cell fields; create makes a new empty .ipynb at path and ignores cell fields, index, and expected_revision",
  }),
  kind: Schema.optional(Schema.Literals(["code", "markdown"])).annotate({
    description: "Cell kind. Required for insert and replace.",
  }),
  language: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  source: Schema.optional(Source).annotate({ description: "Cell source. Required for insert and replace." }),
})
type EditInput = Schema.Schema.Type<typeof EditParams>

function cellEdit(params: EditInput) {
  if (params.action === "create") return Effect.succeed({ action: params.action } as const)
  if (params.action === "delete") {
    if (params.expected_revision === undefined || params.index === undefined)
      return Effect.die(
        new Tool.InvalidArgumentsError({
          tool: "notebook_edit",
          detail: `the "delete" action requires both "expected_revision" and "index"`,
        }),
      )
    return Effect.succeed({ action: params.action } as const)
  }
  if (
    params.kind === undefined ||
    params.source === undefined ||
    params.expected_revision === undefined ||
    params.index === undefined
  )
    return Effect.die(
      new Tool.InvalidArgumentsError({
        tool: "notebook_edit",
        detail: `the "${params.action}" action requires "kind", "source", "expected_revision", and "index"`,
      }),
    )
  return Effect.succeed({
    action: params.action,
    kind: params.kind,
    language: params.language,
    source: params.source,
  })
}

export const NotebookEditTool = Tool.define<
  typeof EditParams,
  { path: string; revision: string; index: number },
  Notebook.Service,
  "notebook_edit"
>(
  "notebook_edit",
  Effect.gen(function* () {
    const notebook = yield* Notebook.Service
    return {
      description:
        // kua_change: outputs come only from a real run; the result says whether the file was saved
        "Insert, replace, delete, or create cells in a live VS Code notebook. To build a notebook from scratch, do not hand-write a .ipynb file: call this tool with action create, then insert cells one at a time. Use this tool, not the text editing tools, to change an existing .ipynb file: it keeps the outputs of the other cells. Cell outputs appear only when a cell is run, by the user or with notebook_execute; never author outputs yourself, and never claim that a cell was run when it was not. insert/replace/delete operate on one cell and require expected_revision and index. create makes a new empty .ipynb at path (the parent directory must exist) and returns its initial revision so you can then insert cells. Paths may be request-directory-relative or safe absolute paths. Pass the latest opaque revision from notebook_read or the previous successful edit unchanged. A stale_revision error requires a fresh read; never blindly retry an index-based edit. The result says whether the notebook was saved on disk.",
      parameters: EditParams,
      execute: (params, ctx) =>
        Effect.gen(function* () {
          const edit = yield* cellEdit(params)
          const index = params.action === "create" ? 0 : params.index!
          // kua_change: start - the rules of `edit`, on the file that is really written, whole text on the card
          gardeDeLAppel(params, "notebook_edit")
          const lieu = situer(yield* InstanceState.context, params.path, params.action === "create")
          assertMutablePath(lieu.cible)
          yield* refuserLecture(lieu.cible)
          yield* ctx.ask({
            permission: "edit",
            patterns: lieu.motifs,
            always: ["*"],
            metadata: {
              filepath: lieu.demande,
              carnet: {
                outil: "notebook_edit",
                path: params.path,
                target: lieu.motifs[1],
                action: params.action,
                cell: edit.action === "create" ? undefined : index + 1,
                ...("kind" in edit ? { kind: edit.kind, language: edit.language, source: edit.source } : {}),
              },
            },
          })
          // The editor writes outside the sandbox: its rules are asked here, after the click that can open `.vscode`.
          yield* assertWrite(lieu.cible)
          // kua_change: end
          const result = yield* run(
            notebook.request({
              operation: "edit",
              sessionID: ctx.sessionID,
              path: params.path,
              target: lieu.cible, // kua_change
              ...(params.expected_revision !== undefined ? { expectedRevision: params.expected_revision } : {}),
              index,
              edit,
            }),
            ctx.abort,
          )
          if (result.operation !== "edit")
            return yield* Effect.die(new Error("Notebook host returned the wrong result type"))
          return {
            title:
              result.action === "create"
                ? `created notebook ${result.path}`
                : `${result.action} notebook cell ${result.index}`,
            // kua_change: start
            output: [yield* render(result), result.keptOutputs && SORTIES_GARDEES, phraseDEnregistrement(result.save)]
              .filter(Boolean)
              .join("\n\n"),
            // kua_change: end
            metadata: { path: result.path, revision: result.revision, index: result.index },
          }
        }).pipe(Effect.orDie), // kua_change
    }
  }),
)

const ExecuteParams = Schema.Struct({ path: Path, expected_revision: Revision, index: Index })

export const NotebookExecuteTool = Tool.define<
  typeof ExecuteParams,
  { path: string; revision: string; index: number },
  Notebook.Service,
  "notebook_execute"
>(
  "notebook_execute",
  Effect.gen(function* () {
    const notebook = yield* Notebook.Service
    return {
      description:
        // kua_change: what the user sees, what can be run, and an outcome that may be unknown
        "Run one code cell of a notebook in the editor, on the user's computer. The user sees the whole code of the cell and approves each run with a click. Pass the zero-based index and the latest opaque revision from notebook_read or notebook_edit unchanged: any change to the notebook since then is refused, and requires a fresh read. A cell over 100 lines or 6000 characters is refused: split it. If no kernel is available, tell the user what to install and do not try again on your own. The result says whether the cell finished, stopped on an error, or has an unknown outcome; never report an unknown outcome as a success, and never run that cell again on your own.",
      parameters: ExecuteParams,
      execute: (params, ctx) =>
        Effect.gen(function* () {
          // kua_change: start - judged, prepared, shown, clicked, then run: src/kua/carnets-executer.ts
          const result = yield* executerLaCellule(notebook, params, ctx)
          return {
            title: titreDeLExecution(result),
            output: [yield* render(result), ...raconterLExecution(result)].join("\n\n"),
            metadata: { path: result.path, revision: result.revision, index: result.index },
          }
        }).pipe(Effect.orDie),
      // kua_change: end
    }
  }),
)
