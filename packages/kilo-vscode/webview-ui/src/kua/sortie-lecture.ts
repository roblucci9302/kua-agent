// kua_change: fichier propre à Kua (M12a, « le bac à sable », partie F). Ébauche : les essais d'abord.
import type { PermissionRequest } from "../types/messages"

export interface Sortie {
  raison?: string
  dossier?: string
}

export function lireSortie(_demande: Pick<PermissionRequest, "toolName" | "args">): Sortie | undefined {
  return undefined
}

export function finDeCommande(_commande: string): { lignes: number; fin: string } | undefined {
  return undefined
}
