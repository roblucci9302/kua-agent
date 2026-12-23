import * as vscode from "vscode"
import { t } from "../i18n" // kua_change: textes traduits

export class KiloCodeActionProvider implements vscode.CodeActionProvider {
  static readonly metadata: vscode.CodeActionProviderMetadata = {
    providedCodeActionKinds: [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.RefactorRewrite],
  }

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    if (range.isEmpty) return []

    const actions: vscode.CodeAction[] = []

    const add = new vscode.CodeAction(t("kua.code.ajouter"), vscode.CodeActionKind.RefactorRewrite) // kua_change: nom affiché
    add.command = { command: "kilo-code.new.addToContext", title: t("kua.code.ajouter") } // kua_change: nom affiché
    actions.push(add)

    const hasDiagnostics = context.diagnostics.length > 0

    if (hasDiagnostics) {
      const fix = new vscode.CodeAction(t("kua.code.corriger"), vscode.CodeActionKind.QuickFix) // kua_change: nom affiché
      fix.command = { command: "kilo-code.new.fixCode", title: t("kua.code.corriger") } // kua_change: nom affiché
      fix.isPreferred = true
      actions.push(fix)
    }

    if (!hasDiagnostics) {
      const explain = new vscode.CodeAction(t("kua.code.expliquer"), vscode.CodeActionKind.RefactorRewrite) // kua_change: nom affiché
      explain.command = { command: "kilo-code.new.explainCode", title: t("kua.code.expliquer") } // kua_change: nom affiché
      actions.push(explain)

      const improve = new vscode.CodeAction(t("kua.code.ameliorer"), vscode.CodeActionKind.RefactorRewrite) // kua_change: nom affiché
      improve.command = { command: "kilo-code.new.improveCode", title: t("kua.code.ameliorer") } // kua_change: nom affiché
      actions.push(improve)
    }

    return actions
  }
}
