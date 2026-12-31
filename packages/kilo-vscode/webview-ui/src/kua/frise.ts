// kua_change: fichier propre à Kua. Le nom d'une barre de la frise, dans la langue de l'utilisateur.
import type { Message, Part } from "../types/messages"
import { label } from "../utils/timeline/colors"

type T = (cle: string, params?: Record<string, string | number>) => string

const PAR_GENRE: Readonly<Record<string, string>> = {
  text: "kua.frise.texte",
  reasoning: "kua.frise.reflexion",
  "step-start": "kua.frise.debutEtape",
  file: "kua.frise.image",
}

// Les outils qui ont leur carte : le même titre qu'elle (kilo-ui/src/components/message-part.tsx, getToolInfo).
// Les autres ont leur phrase dans noms-gestes.ts.
const PAR_OUTIL: Readonly<Record<string, string>> = {
  read: "ui.tool.read",
  list: "ui.tool.list",
  glob: "ui.tool.glob",
  grep: "ui.tool.grep",
  webfetch: "ui.tool.webfetch",
  websearch: "ui.tool.websearch",
  codesearch: "ui.tool.codesearch",
  task: "ui.tool.agent.default",
  bash: "ui.tool.shell",
  background_process: "ui.tool.shell",
  edit: "ui.messagePart.title.edit",
  write: "ui.messagePart.title.write",
  apply_patch: "ui.tool.patch",
  todowrite: "ui.tool.todos",
  todoread: "ui.tool.todos.read",
  question: "ui.tool.questions",
  skill: "ui.tool.skill",
  chart: "kua.frise.graphique",
}

/** Un outil inconnu ou venu d'un MCP n'a pas de texte : il garde son nom. */
function nomDeLOutil(outil: string, t: T) {
  const cle = Object.hasOwn(PAR_OUTIL, outil) ? PAR_OUTIL[outil]! : `kua.outil.${outil}`
  const texte = t(cle)
  return texte === cle ? outil : texte
}

export function nomBarre(part: Part, msg: Message | undefined, t: T): string {
  if (part.type === "tool") return nomDeLOutil(part.tool, t)
  // La fin d'une étape peut porter le modèle choisi automatiquement : seuls les premiers mots changent.
  if (part.type === "step-finish") return label(part, msg).replace("Step finish", () => t("kua.frise.finEtape"))
  return t(Object.hasOwn(PAR_GENRE, part.type) ? PAR_GENRE[part.type]! : "kua.frise.autre")
}
