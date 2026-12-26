// kua_change: fichier propre à Kua : les comptes de jetons, écrits à la française (« 74,9 k »).
import { formatCompactCount } from "../utils/format"

export function compteKua(valeur: number, langue: string): string {
  const court = formatCompactCount(valeur)
  if (langue !== "fr") return court
  return court.replace(".", ",").replace(/K$/, "\u00a0k").replace(/M$/, "\u00a0M")
}
