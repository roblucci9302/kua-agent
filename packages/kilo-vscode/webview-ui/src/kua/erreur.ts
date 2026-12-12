// kua_change: fichier propre à Kua (N5b, « la carte d'erreur de Kua »). Ébauche : le classement vient avec la carte.
import type { Message } from "../types/messages"

export type CasErreur = "panne" | "cle" | "autre"

export function casErreur(_error: Message["error"]): CasErreur {
  throw new Error("casErreur : pas encore écrit")
}
