import * as vscode from "vscode"
import { validAutocompleteModel, validAutocompleteProvider } from "../../shared/autocomplete-models"
import { AUTOCOMPLETION } from "../../kua/autocompletion" // kua_change
import { repondreCompletion } from "../../kua/completion-messages" // kua_change

type Message = {
  type: string
}

type Post = (msg: unknown) => void

export async function routeAutocompleteMessage(message: Message, post: Post): Promise<boolean> {
  if (message.type === "requestAutocompleteSettings") {
    post(buildAutocompleteSettingsMessage())
    return true
  }

  // kua_change: l'onglet « Complétion » des Réglages, celle de Kua (src/kua/completion-messages.ts)
  if (message.type === "kuaCompletion") return repondreCompletion(message, post)

  // kua_change: autocomplétion coupée (src/kua/autocompletion.ts) : la demande de saisie assistée est prise ici, avant
  // le grand aiguillage de KiloProvider, et reste sans effet
  if (!AUTOCOMPLETION && message.type === "requestChatCompletion") return true

  return false
}

export function buildAutocompleteSettingsMessage() {
  const config = vscode.workspace.getConfiguration("kilo-code.new.autocomplete")
  // Pass through provider/model as-is (null when unset) so the webview can
  // distinguish "user hasn't picked" from "user picked the current default."
  // The runtime resolves null → DEFAULT_AUTOCOMPLETE_MODEL via getAutocompleteModel().
  return {
    type: "autocompleteSettingsLoaded" as const,
    settings: {
      enableAutoTrigger: config.get<boolean>("enableAutoTrigger", true),
      enableSmartInlineTaskKeybinding: config.get<boolean>("enableSmartInlineTaskKeybinding", false),
      // kua_change: annoncée coupée avec l'autocomplétion, quel que soit un ancien réglage
      enableChatAutocomplete: AUTOCOMPLETION && config.get<boolean>("enableChatAutocomplete", false),
      provider: config.get<string>("provider") ?? null,
      model: config.get<string>("model") ?? null,
    },
  }
}

/** Push autocomplete settings to the webview whenever VS Code config changes. */
export function watchAutocompleteConfig(post: Post): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("kilo-code.new.autocomplete")) {
      post(buildAutocompleteSettingsMessage())
    }
  })
}

export function validAutocompleteSetting(key: string, value: unknown) {
  if (key === "model") {
    // Allow clearing back to the server-side default.
    if (value === null || value === undefined) return true
    return validAutocompleteModel(value)
  }

  if (key === "provider") {
    if (value === null || value === undefined) return true
    return validAutocompleteProvider(value)
  }

  if (key === "enableAutoTrigger") return typeof value === "boolean"
  if (key === "enableSmartInlineTaskKeybinding") return typeof value === "boolean"
  if (key === "enableChatAutocomplete") return typeof value === "boolean"

  return false
}
