import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { describe, expect, test } from "bun:test"
import { Agent } from "@/agent/agent"
import { Notebook } from "@/kilocode/notebook/service"
import * as KiloAgent from "@/kilocode/agent"
import { NotebookEditTool, NotebookExecuteTool, NotebookReadTool } from "@/kilocode/tool/notebook-host"
import { MessageID, SessionID } from "@/session/schema"
import * as Tool from "@/tool/tool"
import { ToolJsonSchema } from "@/tool/json-schema"
import { Truncate } from "@/tool/truncate"
import { Effect, Layer } from "effect"
import { testEffect } from "../lib/effect"
// kua_change: start
import { realpathSync, writeFileSync } from "node:fs"
import path from "node:path"
import { InstanceState } from "@/effect/instance-state"
// kua_change: end

const calls: Notebook.Input[] = []
const notebook = Layer.mock(Notebook.Service, {
  request: (input) => {
    calls.push(input)
    if (input.operation === "read")
      return Effect.succeed({
        operation: "read" as const,
        path: input.path,
        requestPath: input.path,
        revision: "content:read",
        cells: [{ index: 0, kind: "code" as const, language: "python", source: "x".repeat(200_000) }],
      })
    if (input.operation === "edit")
      return Effect.succeed({
        operation: "edit" as const,
        path: input.path,
        requestPath: input.path,
        revision: input.edit.action === "create" ? "content:create" : "content:edit",
        index: input.index,
        action: input.edit.action,
      })
    return Effect.succeed({
      operation: "execute" as const,
      path: input.path,
      requestPath: input.path,
      revision: "content:execute",
      index: input.index,
      status: "success" as const,
      outputs: [],
    })
  },
})
const it = testEffect(Layer.mergeAll(notebook, AppNodeBuilder.build(Agent.node), AppNodeBuilder.build(Truncate.node)))

function context(asks: Parameters<Tool.Context["ask"]>[0][]): Tool.Context {
  return {
    sessionID: SessionID.make("ses_notebook_tools"),
    messageID: MessageID.make("msg_notebook_tools"),
    agent: "build",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    ask: (input) => Effect.sync(() => asks.push(input)),
  }
}

describe("native notebook tools", () => {
  it.instance(
    "uses dedicated permissions and bounded structured output",
    () =>
      Effect.gen(function* () {
        calls.length = 0
        const asks: Parameters<Tool.Context["ask"]>[0][] = []
        const read = yield* NotebookReadTool.pipe(Effect.flatMap(Tool.init))
        const edit = yield* NotebookEditTool.pipe(Effect.flatMap(Tool.init))
        const execute = yield* NotebookExecuteTool.pipe(Effect.flatMap(Tool.init))
        const ctx = context(asks)
        writeFileSync(path.join(yield* InstanceState.directory, "analysis.ipynb"), "{}") // kua_change: it must exist

        const readResult = yield* read.execute({ path: "analysis.ipynb", include_outputs: true }, ctx)
        const editResult = yield* edit.execute(
          {
            path: "analysis.ipynb",
            expected_revision: "content:read",
            index: 0,
            action: "replace",
            kind: "code",
            language: "python",
            source: "print(42)",
          },
          ctx,
        )
        const executeResult = yield* execute.execute(
          { path: "/workspace/analysis.ipynb", expected_revision: "content:edit", index: 0 },
          ctx,
        )

        expect(asks.map((item) => item.permission)).toEqual(["read", "edit", "notebook_execute"]) // kua_change
        expect(asks.map((item) => item.patterns[0])).toEqual([
          "analysis.ipynb",
          "analysis.ipynb",
          "/workspace/analysis.ipynb",
        ])
        expect(calls.map((item) => item.operation)).toEqual(["read", "edit", "execute"])
        expect(calls[1]).toMatchObject({ expectedRevision: "content:read" })
        expect(calls[2]).toMatchObject({ expectedRevision: "content:edit" })
        expect(readResult.output.length).toBeLessThanOrEqual(20_000)
        const rendered = JSON.parse(readResult.output)
        expect(rendered).toMatchObject({ truncated: true, omittedCharacters: expect.any(Number) })
        expect(rendered.preview).toContain('"revision"')
        expect(rendered.preview).not.toContain("requestPath")
        expect(editResult.metadata.revision).toBe("content:edit")
        expect(executeResult.metadata.index).toBe(0)
      }),
    { git: true },
  )

  it.instance(
    "exposes notebook_edit without a top-level schema union",
    () =>
      Effect.gen(function* () {
        const edit = yield* NotebookEditTool.pipe(Effect.flatMap(Tool.init))
        const schema = ToolJsonSchema.fromTool(edit)
        expect(schema.type).toBe("object")
        expect(schema.anyOf).toBeUndefined()
        expect(schema.oneOf).toBeUndefined()
        expect(schema.allOf).toBeUndefined()
      }),
    { git: true },
  )

  it.instance(
    "rejects insert without kind and source before asking for permission",
    () =>
      Effect.gen(function* () {
        const edit = yield* NotebookEditTool.pipe(Effect.flatMap(Tool.init))
        const asks: Parameters<Tool.Context["ask"]>[0][] = []
        const ctx = context(asks)
        const exit = yield* edit
          .execute({ path: "analysis.ipynb", expected_revision: "content:read", index: 0, action: "insert" }, ctx)
          .pipe(Effect.exit)
        expect(exit._tag).toBe("Failure")
        expect(asks).toEqual([])
      }),
    { git: true },
  )

  it.instance(
    "creates a new notebook through notebook_edit without a revision or cell fields",
    () =>
      Effect.gen(function* () {
        calls.length = 0
        const edit = yield* NotebookEditTool.pipe(Effect.flatMap(Tool.init))
        const asks: Parameters<Tool.Context["ask"]>[0][] = []
        const ctx = context(asks)
        const result = yield* edit.execute({ path: "fresh.ipynb", action: "create" }, ctx)

        // kua_change: start - the permission of the files, and the target that was judged
        const target = path.join(realpathSync(yield* InstanceState.directory), "fresh.ipynb")
        expect(asks.map((item) => item.permission)).toEqual(["edit"])
        expect(calls).toEqual([
          {
            operation: "edit",
            sessionID: ctx.sessionID,
            path: "fresh.ipynb",
            target,
            index: 0,
            edit: { action: "create" },
          },
        ])
        // kua_change: end
        expect(result.title).toContain("created notebook")
        expect(result.metadata).toMatchObject({ path: "fresh.ipynb", revision: "content:create", index: 0 })
      }),
    { git: true },
  )
})

// kua_change: reading and editing follow the rules of the files; only running a cell keeps a default of its own
test("keeps a dedicated VS Code notebook permission default for execution only", () => {
  const prev = process.env.KILO_CLIENT
  try {
    process.env.KILO_CLIENT = "vscode"
    // kua_change: start
    const rules = KiloAgent.prepare({}, { experimentalSharedAgentBoard: false }).defaultsPatch
    expect(rules.filter((rule) => rule.permission.startsWith("notebook_"))).toMatchObject([
      { permission: "notebook_execute", pattern: "*", action: "ask" },
    ])
    // kua_change: end
  } finally {
    if (prev === undefined) delete process.env.KILO_CLIENT
    if (prev !== undefined) process.env.KILO_CLIENT = prev
  }
})
