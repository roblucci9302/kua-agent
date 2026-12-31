import type * as vscode from "vscode"

export const NOTEBOOK_LIMITS = {
  source: 64 * 1024,
  sources: 256 * 1024,
  item: 16 * 1024,
  output: 64 * 1024,
  outputs: 256 * 1024,
} as const

export type NotebookCellKind = "code" | "markdown"

export interface NotebookText {
  text: string
  bytes: number
  truncated?: true
}

export interface NotebookOutput {
  mime: string
  text?: string
  name?: string
  message?: string
  stack?: string
  omitted?: boolean
  truncated?: boolean
}

export interface NotebookExecution {
  order?: number
  success?: boolean
  started?: number
  ended?: number
}

export interface NotebookCell {
  index: number
  kind: NotebookCellKind
  language: string
  source: string
  execution?: NotebookExecution
  outputs?: NotebookOutput[]
}

export interface NotebookReadResult {
  operation: "read"
  path: string
  requestPath: string
  revision: string
  cells: NotebookCell[]
  truncated?: boolean
}

export interface NotebookEditResult {
  operation: "edit"
  path: string
  requestPath: string
  revision: string
  index: number
  action: "insert" | "replace" | "delete" | "create"
  cell?: NotebookCell
  // kua_change: start - what happened to the file, and whether the replaced cell kept its former outputs
  save?: "saved" | "kept_unsaved" | "earlier_unsaved" | "failed" | "closed" | "moved"
  keptOutputs?: boolean
  // kua_change: end
}

export interface NotebookExecuteResult {
  operation: "execute"
  path: string
  requestPath: string
  revision: string
  index: number
  // kua_change: start - without a verdict of the kernel the outcome is unknown, and why; what became of the file
  status: "success" | "error" | "unknown"
  reason?: "not_started" | "abandoned" | "still_running" | "closed" | "changed" | "no_verdict"
  save?: NotebookEditResult["save"]
  formatted?: boolean // a setting of the user formatted the cell right before it ran
  // kua_change: end
  outputs: NotebookOutput[]
  truncated?: boolean
}

// kua_change: start - a cell ready to run, with the whole code that the card shows
export interface NotebookPrepareResult {
  operation: "prepare"
  path: string
  requestPath: string
  revision: string
  index: number
  language: string
  source: string
  kernel: "ready"
}

export interface NotebookPrepareRequest {
  path: string
  directory: string
  expectedRevision: string
  index: number
  target?: string
}
// kua_change: end

export interface NotebookCellInput {
  kind: NotebookCellKind
  language?: string
  source: string
}

export type NotebookEdit =
  | ({ action: "insert" } & NotebookCellInput)
  | ({ action: "replace" } & NotebookCellInput)
  | { action: "delete" }
  | { action: "create" }

export interface NotebookReadRequest {
  path: string
  directory: string
  includeOutputs: boolean
  target?: string // kua_change: the real file that the engine judged
}

export interface NotebookEditRequest {
  target?: string // kua_change
  path: string
  directory: string
  expectedRevision?: string
  index: number
  edit: NotebookEdit
}

export interface NotebookExecuteRequest {
  path: string
  directory: string
  expectedRevision: string
  index: number
  target?: string // kua_change
  approved?: { language: string; source: string } // kua_change: the code that the user accepted
  signal?: AbortSignal
  timeout?: number
}

export interface NotebookAccess {
  validateAccess(path: string): boolean | Promise<boolean>
}

export interface NotebookAdapterDeps {
  documents(): readonly vscode.NotebookDocument[]
  open(uri: vscode.Uri): Promise<vscode.NotebookDocument>
  write(uri: vscode.Uri, content: Uint8Array): Promise<void>
  apply(edit: vscode.WorkspaceEdit): Promise<boolean>
  execute(command: string, ...args: unknown[]): Promise<unknown>
  change(listener: (event: vscode.NotebookDocumentChangeEvent) => void): vscode.Disposable
  close(listener: (document: vscode.NotebookDocument) => void): vscode.Disposable
  uri(path: string): vscode.Uri
  edit(uri: vscode.Uri, edits: vscode.NotebookEdit[]): vscode.WorkspaceEdit
  insert(index: number, cells: vscode.NotebookCellData[]): vscode.NotebookEdit
  replace(index: number, cells: vscode.NotebookCellData[]): vscode.NotebookEdit
  delete(index: number): vscode.NotebookEdit
  cell(input: NotebookCellInput): vscode.NotebookCellData
}
