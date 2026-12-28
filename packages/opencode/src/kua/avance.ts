// kua : entre deux résumés de mémoire, le travail avance-t-il ? Oui si un outil a réussi un geste jamais fait dans ce tour.
// Relire le même gros fichier après chaque résumé n'est pas avancer : sans cette règle, le moteur résumerait et paierait sans fin.
import { createHash } from "node:crypto"
import type { MessageV2 } from "@/session/message-v2"

/** Ce qui fait un geste nouveau, pour les outils qu'un modèle rappelle en changeant les mots. Vide : jamais une avance, tenir
 * une liste ou chercher ne compte que par ce qui suit. Un outil absent d'ici compte par toute son entrée. */
const CIBLES: ReadonlyMap<string, readonly string[]> = new Map([
  ["read", ["filePath"]],
  ["bash", ["command"]],
  ["webfetch", ["url"]],
  ["todowrite", []],
  ["grep", []],
  ["glob", []],
  ["websearch", []],
])

function geste(outil: string, entree: Record<string, unknown>) {
  const cibles = CIBLES.get(outil)
  if (cibles?.length === 0) return
  return createHash("sha256")
    .update(JSON.stringify([outil, cibles ? cibles.map((nom) => entree[nom]) : entree]))
    .digest("hex")
}

export function suivreLAvance() {
  const faits = new Set<string>()
  return {
    /** Vrai si cette réponse a réussi au moins un geste nouveau. Tous sont retenus. */
    noter(parts: readonly MessageV2.Part[]) {
      const avant = faits.size
      for (const part of parts) {
        if (part.type !== "tool" || part.state.status !== "completed") continue
        const fait = geste(part.tool, part.state.input)
        if (fait) faits.add(fait)
      }
      return faits.size > avant
    },
  }
}
