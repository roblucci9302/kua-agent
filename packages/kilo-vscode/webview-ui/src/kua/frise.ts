// kua_change: fichier propre à Kua. Le nom d'une barre de la frise (« aucun nom technique »).
import type { Message, Part } from "../types/messages"
import { label } from "../utils/timeline/colors"

type T = (cle: string, params?: Record<string, string | number>) => string

export function nomBarre(part: Part, msg: Message | undefined, _t: T): string {
  return label(part, msg)
}
