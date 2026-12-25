// kua_change: fichier propre à Kua (« le tutoiement »).
// Les textes français de l'extension que Kilo écrit au « vous », réécrits et lus avant les siens (textes-hote.ts).
// Ceux du panneau sont dans webview-ui/src/kua/tutoiement.ts.
export const TUTOIEMENT_HOTE: Record<string, string> = {
  "kilocode:autocomplete.statusBar.tooltip.noUsableProvider": "**Aucun modèle de saisie automatique configuré**\n\nPour activer la saisie automatique, ajoute un profil avec l'un de ces fournisseurs pris en charge : {{providers}}.\n\n[Ouvrir les paramètres]({{command}})",
  "kilocode:autocomplete.incompatibilityExtensionPopup.message": "La saisie automatique de Kua est bloquée par un conflit avec GitHub Copilot. Pour résoudre ce problème, désactive les suggestions en ligne de Copilot.",
  "kilocode:attention.question": "Kua a besoin de ta réponse.",
  "mcp.auth.browserFailed": "Kua n'a pas pu ouvrir de navigateur pour {{name}}. Ouvre l'URL d'autorisation sur la machine qui exécute Kua pour terminer la connexion.",
}
