// kua : où se trouve le shell au fil d'une ligne. Kilo lisait chaque chemin depuis le dossier de départ : dans
// `cd src/a && …` puis `cd ../.. && …`, la ligne semblait sortir du projet, et demandait un accord pour rien.
//
// Deux `cd` sont crus, et eux seuls : celui qui ouvre la ligne, vers un vrai dossier écrit en clair (rien n'a pu le déplacer
// avant lui), puis ceux qui remontent de là, puisque ces dossiers existent. Après tout autre `cd`, chaque dossier déjà vu
// reste possible, et un chemin qui sort du projet depuis l'un d'eux demande, comme chez Kilo.
import { accessSync, constants, realpathSync, statSync } from "node:fs"
import path from "node:path"
import type { Node } from "web-tree-sitter"
import { JOUENT_UN_TEXTE, NOM_EN_CLAIR, sansGuillemets } from "./sans-carte"

/** Au-delà, on ne suit plus : les chemins se lisent depuis le départ, comme chez Kilo. */
const DOSSIERS_MAX = 32
/** Un tour de boucle ou un appel de fonction rejoue un `cd` déjà lu : l'ordre du texte n'est plus celui des gestes. */
const REJOUENT = ["for_statement", "c_style_for_statement", "while_statement", "function_definition"]
const CHANGENT_DE_DOSSIER = /\b(?:cd|pushd|popd|chdir)\b/g
const EXPANSIONS = /\$\{\w*\}|\$\w+/g
/** Un mot que le shell doit d'abord transformer. */
const A_TRANSFORMER = /[\\"'`$*?{~]/
/** Un dossier que le shell prend tel quel : ni option, ni variable, ni joker, même entre guillemets, car la lecture s'y arrête. */
const LITTERAL = /^(?:[\w./@][\w./@+-]*|"[^"$`\\!~+*?[-][^"$`\\!*?[]*"|'[^'~+*?[-][^'*?[]*')$/
/** Un dossier déplacé sous le shell : `..` n'y mène plus là où son nom le disait. */
const DEPLACE = /(?:^|\/)mv$/

/** On ne suit une ligne que si chaque changement de dossier y est écrit en clair, une fois, comme une commande. */
function seSuit(ligne: Node): boolean {
  if (ligne.descendantsOfType(REJOUENT).length > 0) return false
  const noms = ligne.descendantsOfType("command_name").map((nom) => nom?.text ?? "")
  if (noms.some((nom) => JOUENT_UN_TEXTE.has(nom) || (A_TRANSFORMER.test(nom) && !NOM_EN_CLAIR.test(nom)))) return false
  if (noms.some((nom) => DEPLACE.test(nom))) return false
  const enClair = noms.filter((nom) => nom !== "" && nom.replace(CHANGENT_DE_DOSSIER, "") === "").length
  const cites = sansGuillemets(ligne.text).replace(EXPANSIONS, "").match(CHANGENT_DE_DOSSIER)?.length ?? 0
  return cites === enClair
}

export function suivreLesDossiers(depart: string, ligne: Node) {
  const vus = new Set([depart])
  let possibles: readonly string[] = [depart]
  /** Le dossier où le shell se trouve, tant que chaque `cd` a été cru. */
  let certain: string | undefined
  let suivie = seSuit(ligne)

  const cru = (cd: Node, cible: string) => {
    const instruction = cd.child(0)?.text === "cd" && LITTERAL.test(cd.child(1)?.text ?? "") ? joueeASurement(cd) : undefined
    if (!instruction) return false
    if (certain !== undefined) return remonte(certain, cible)
    // `CDPATH` mènerait `cd src` ailleurs. Posé dans la ligne, il vient trop tard pour celui qui l'ouvre.
    return vus.size === 1 && !instruction.previousSibling && !process.env.CDPATH && estUnVraiDossier(depart, cible)
  }

  return {
    possibles: () => possibles,
    /** La ligne passe par ce `cd` ; `cibles` : où il mène, depuis chacun des dossiers possibles. */
    avancer(cd: Node, cibles: readonly string[]) {
      if (!suivie) return
      const [cible] = cibles
      certain = cible !== undefined && cibles.length === 1 && cru(cd, cible) ? cible : undefined
      for (const une of cibles) vus.add(une)
      suivie = vus.size <= DOSSIERS_MAX
      if (!suivie) possibles = [depart]
      else possibles = certain === undefined ? [...vus] : [certain]
    },
  }
}

/** Le même dossier, ou l'un de ceux qui le contiennent. */
function remonte(actuel: string, cible: string): boolean {
  const reste = path.relative(cible, actuel)
  return !path.isAbsolute(reste) && reste.split(path.sep)[0] !== ".."
}

/** Un dossier où l'on peut entrer, et qu'aucun lien n'emmène ailleurs : `..` y remonte là où son nom le dit. */
function estUnVraiDossier(depart: string, cible: string): boolean {
  try {
    accessSync(cible, constants.X_OK)
    return statSync(cible).isDirectory() && realpathSync(cible) === path.resolve(realpathSync(depart), path.relative(depart, cible))
  } catch {
    return false
  }
}

/**
 * L'instruction de la ligne que ce `cd dossier` commence, s'il est joué à coup sûr : ni après `&&` ou `||`, ni dans `( )`, un
 * tuyau, `if` ou l'arrière-plan. Une redirection peut échouer et l'empêcher ; celle d'une suite ne vaut que pour sa fin.
 */
function joueeASurement(cd: Node): Node | undefined {
  if (cd.childCount !== 2) return undefined
  const monter = (noeud: Node): Node | undefined => {
    const parent = noeud.parent
    if (!parent || noeud.nextSibling?.type === "&") return undefined
    if (parent.type === "program") return noeud
    const transparent = parent.type === "list" || (parent.type === "redirected_statement" && noeud.type === "list")
    return transparent && parent.firstChild?.id === noeud.id ? monter(parent) : undefined
  }
  return monter(cd)
}
