// kua : où se trouve le shell au fil d'une ligne. Kilo lisait chaque chemin depuis le dossier de départ : dans
// `cd src/a && …` puis `cd ../.. && …`, la ligne semblait sortir du projet, et demandait un accord pour rien.
// Un `cd` n'est cru que s'il est joué à coup sûr ; sinon, tous les dossiers déjà vus restent possibles, et un chemin qui
// sort du projet depuis l'un d'eux demande. Jamais plus permissif que Kilo quand la ligne se rejoue ou redéfinit `cd`.
import { realpathSync, statSync } from "node:fs"
import path from "node:path"
import type { Node } from "web-tree-sitter"

/** Au-delà, on ne suit plus : les chemins se lisent depuis le départ, comme chez Kilo. */
const DOSSIERS_MAX = 32
/** Ce qui entoure la première commande d'une instruction sans changer qu'elle est jouée, ni par quel shell. */
const TRANSPARENTS = new Set(["list", "redirected_statement"])

/** Un tour de boucle ou un appel de fonction rejoue un `cd` déjà lu : l'ordre du texte n'est plus celui des gestes. */
const REJOUENT = ["for_statement", "c_style_for_statement", "while_statement", "function_definition"]
/** Ce qui change le sens de `cd`, ou joue un texte que l'analyseur ne lit pas. */
const CACHENT_CD = /(?<![\w./-])(?:CDPATH|alias|eval|source|trap|\.\s)/
const CHANGENT_DE_DOSSIER = /\b(?:cd|pushd|popd|chdir)\b/g
/** `\cd`, `"cd"`, `$X` : un nom que le shell doit d'abord transformer. Avec une barre, c'est un fichier : il ne nous déplace pas. */
const NOM_A_TRANSFORMER = /^[^/]*[\\"'`$][^/]*$/

/** On ne suit une ligne que si chaque changement de dossier y est écrit en clair, une fois, comme une commande. */
function seSuit(ligne: Node): boolean {
  if (ligne.descendantsOfType(REJOUENT).length > 0 || CACHENT_CD.test(ligne.text)) return false
  const noms = ligne.descendantsOfType("command_name").map((nom) => nom?.text ?? "")
  const enClair = noms.filter((nom) => nom.replace(CHANGENT_DE_DOSSIER, "") === "" && nom !== "").length
  const cites = ligne.text.match(CHANGENT_DE_DOSSIER)?.length ?? 0
  return cites === enClair && !noms.some((nom) => NOM_A_TRANSFORMER.test(nom))
}

export function suivreLesDossiers(depart: string, ligne: Node) {
  const vus = new Set([depart])
  let possibles: readonly string[] = [depart]
  let suivie = seSuit(ligne)
  return {
    possibles: () => possibles,
    avancer(cibles: readonly string[], sur: boolean) {
      if (!suivie) return
      for (const cible of cibles) vus.add(cible)
      suivie = vus.size <= DOSSIERS_MAX
      if (!suivie) possibles = [depart]
      else possibles = sur && cibles.every((cible) => estUnVraiDossier(depart, cible)) ? cibles : [...vus]
    },
  }
}

/** Un dossier qui existe, et qu'aucun lien n'emmène ailleurs : `..` y remonte là où son nom le dit. */
function estUnVraiDossier(depart: string, cible: string): boolean {
  try {
    return statSync(cible).isDirectory() && realpathSync(cible) === path.resolve(realpathSync(depart), path.relative(depart, cible))
  } catch {
    return false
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
