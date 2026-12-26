// kua_change: fichier propre à Kua : la règle qui a permis une action, en une phrase simple. Le motif « * » d'une action
// connue se dit sans lui ; tout autre motif reste visible tel quel. Les phrases sont dans kua/textes.ts.

const CONNUES = new Set([
  "edit",
  "bash",
  "read",
  "glob",
  "grep",
  "list",
  "webfetch",
  "websearch",
  "task",
  "external_directory",
])

/** La clé du texte de Kua pour la règle `permission` `pattern` ; ses paramètres sont ceux de `ui.approval.rule`. */
export function cleRegle(regle: { permission?: unknown; pattern?: unknown }): string {
  const permission = String(regle.permission)
  const forme = regle.pattern === "*" ? "tout" : "motif"
  if (permission === "*") return "kua.regle.toutes.motif"
  return `kua.regle.${CONNUES.has(permission) ? permission : "autre"}.${forme}`
}
