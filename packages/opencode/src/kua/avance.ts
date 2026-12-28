// kua : entre deux résumés de mémoire, le travail avance-t-il ? Oui si un outil a réussi un geste jamais fait dans ce tour.
// Relire le même gros fichier après chaque résumé n'est pas avancer : sans cette règle, le moteur résumerait et paierait sans fin.
import { createHash } from "node:crypto"
import type { MessageV2 } from "@/session/message-v2"

/** Le modèle reformule la description d'une même commande : elle ne fait pas un geste nouveau. */
const geste = (outil: string, { description: _, ...entree }: Record<string, unknown>) =>
  createHash("sha256")
    .update(JSON.stringify([outil, entree]))
    .digest("hex")

export function suivreLAvance() {
  const faits = new Set<string>()
  return {
    /** Vrai si cette réponse a réussi au moins un geste nouveau. Tous sont retenus. */
    noter(parts: readonly MessageV2.Part[]) {
      const avant = faits.size
      for (const part of parts)
        if (part.type === "tool" && part.state.status === "completed") faits.add(geste(part.tool, part.state.input))
      return faits.size > avant
    },
  }
}
