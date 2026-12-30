// Ce qu'une demande annoncée comme complétion doit être. L'annonce vient du client, qui peut mentir : elle n'ouvre donc que
// ce qui a la forme et le petit prix d'une complétion.
import type { Modele } from "../prix.ts"
import type { Contexte } from "./regles.ts"

/** Le plus long corps reçu. La plus longue demande de l'éditeur, 8 000 signes de fichier et leur consigne, y tient. */
export const CORPS_COMPLETION_OCTETS = 64 * 1024
/** Celle que demande le moteur (packages/opencode/src/kua/completion.ts, JETONS_MAX). */
const SORTIE_COMPLETION = 128

type Lue = { modele: Modele; sortie: number; contexte: Contexte; flux: boolean }

/** Pour le journal : la première raison de refuser cette complétion, ou rien. */
export function ecartDeCompletion({ modele, sortie, contexte, flux }: Lue): string | undefined {
  if (modele.role !== "economique") return "completion_modele"
  if (sortie > SORTIE_COMPLETION) return "completion_sortie"
  if (contexte.outils) return "completion_outil"
  if (contexte.images > 0) return "completion_image"
  if (contexte.cacheLong) return "completion_cache"
  if (contexte.reflexionChiffree) return "completion_reflexion"
  return flux ? "completion_flux" : undefined
}
