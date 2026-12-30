// kua_change: fichier propre à Kua. Les noms des entrées de la liste ouverte par « @ », écrits en anglais dans le code de
// l'amont (`hooks/file-mention-utils.ts`), qui y cherche aussi ces mots français (`MOTS`).
type Texte = { nom: string; detail: string }

const TEXTES: Record<"fr" | "en", Record<string, Texte>> = {
  fr: {
    model: { nom: "Modèle", detail: "Désigner un modèle pour les sous-agents" },
    terminal: { nom: "Terminal", detail: "Ce qu'affiche le terminal actif" },
    "git-changes": { nom: "Changements git", detail: "Les changements en cours du projet" },
    "past-chats": { nom: "Conversations passées", detail: "Rechercher une conversation" },
    "file-picker": { nom: "Parcourir les fichiers…", detail: "Choisir un fichier hors du projet" },
  },
  en: {
    model: { nom: "Model", detail: "Reference a model for subagents" },
    terminal: { nom: "Terminal", detail: "Active terminal output" },
    "git-changes": { nom: "Git changes", detail: "Current project changes" },
    "past-chats": { nom: "Past chats", detail: "Search previous conversations" },
    "file-picker": { nom: "Browse files…", detail: "Select a file outside the project" },
  },
}

/** Le nom et le détail montrés pour ce type d'entrée ; `undefined` pour un fichier, un dossier ou une conversation. */
export function texteMention(type: string, langue: string): Texte | undefined {
  return TEXTES[langue === "fr" ? "fr" : "en"][type]
}

/** Les mots français qui trouvent une entrée, en plus des siens. */
export const MOTS = {
  model: ["modèle", "modèles"],
  changes: ["changements git", "changements", "modifications", "différences"],
  chats: ["conversations passées", "conversations", "historique"],
  picker: ["parcourir"],
} as const
