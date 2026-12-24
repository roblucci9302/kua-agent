import * as vscode from "vscode"
import type { KiloConnectionService } from "../cli-backend"

/**
 * Start the CLI backend if a workspace folder exists.
 * Idempotent — connectionService.connect() deduplicates concurrent calls.
 */
export function ensureBackendForAutocomplete(connection: KiloConnectionService): void {
  // kua_change: ce préchauffage sert à toute l'extension : il ne dépend plus du réglage d'autocomplétion
  const dir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  if (!dir) return
  connection.connect(dir).catch((err) => {
    console.error("[Kilo New] Autocomplete: Failed to start CLI backend:", err)
  })
}
