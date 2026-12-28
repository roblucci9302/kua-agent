// kua : où se trouve le shell au fil d'une ligne. Kilo lisait chaque chemin depuis le dossier de départ : dans
// `cd src/a && …` puis `cd ../.. && …`, la ligne semblait sortir du projet, et demandait un accord pour rien.
// Un `cd` n'est cru que s'il est joué à coup sûr ; sinon, tous les dossiers déjà vus restent possibles, et un chemin qui
// sort du projet depuis l'un d'eux demande.
import type { Node } from "web-tree-sitter"

/** Au-delà, on ne suit plus : les chemins se lisent depuis le départ, comme chez Kilo. */
const DOSSIERS_MAX = 32
/** Ce qui entoure la première commande d'une instruction sans changer qu'elle est jouée, ni par quel shell. */
const TRANSPARENTS = new Set(["list", "redirected_statement"])

export function suivreLesDossiers(depart: string) {
  const vus = new Set([depart])
  let possibles: readonly string[] = [depart]
  return {
    possibles: () => possibles,
    avancer(cibles: readonly string[], sur: boolean) {
      for (const cible of cibles) vus.add(cible)
      if (sur) possibles = cibles
      else possibles = vus.size > DOSSIERS_MAX ? [depart] : [...vus]
    },
  }
}

/** `cd dossier`, seul et en tête d'une instruction de la ligne : ni après `||`, ni dans `( )`, un tuyau, `if` ou l'arrière-plan. */
export function joueASurement(cd: Node): boolean {
  if (cd.childCount !== 2) return false
  const monter = (noeud: Node): boolean => {
    const parent = noeud.parent
    if (!parent || noeud.nextSibling?.type === "&") return false
    if (parent.type === "program") return true
    return TRANSPARENTS.has(parent.type) && parent.firstChild?.id === noeud.id && monter(parent)
  }
  return monter(cd)
}
