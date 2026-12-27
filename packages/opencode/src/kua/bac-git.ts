// kua_change: module de Kua (M12a, « le bac à sable ») : reconnaître une commande qui écrit dans `.git` ou joint un serveur.
//
// La lecture se fait sur les commandes que l'analyseur a trouvées, pas sur le texte : un message de plusieurs lignes ou
// un `$(cat <<EOF …)` n'empêche plus de reconnaître `git commit`. Elle ne sert qu'à poser la bonne question : une forme
// qu'elle manque (`sh -c 'git push'`) tourne dans le bac, où `.git` ne s'écrit pas et où aucune clé ne se lit.
import type { Node } from "web-tree-sitter"
import { mutates } from "@/kilocode/sandbox/git"

/** `git` : écrire dans `.git`, dans le bac. `serveur` : il faut les clés de l'utilisateur, donc sortir du bac. */
export type Besoin = "git" | "serveur"

export interface Commande {
  /** Le programme et ses arguments, tels qu'écrits. */
  readonly mots: readonly string[]
}

const RESEAU = new Set(["push", "pull", "fetch", "clone", "ls-remote", "submodule", "lfs"])
/** Les gestes de `git remote` qui interrogent le serveur ; les autres ne touchent qu'aux réglages. */
const REMOTE_EN_LIGNE = new Set(["update", "show", "prune", "set-head"])
const ENROBAGES = new Set(["command", "env", "exec", "nohup", "time"])
const AFFECTATION = /^[A-Za-z_][A-Za-z0-9_]*\+?=/
const MOT_SIMPLE = /^[\w@%+=:,./~^{}-]+$/
const OPTIONS_A_VALEUR = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"])

function nu(mot: string) {
  const premier = mot[0]
  if (mot.length >= 2 && (premier === '"' || premier === "'") && mot.at(-1) === premier) return mot.slice(1, -1)
  return mot.startsWith("\\") ? mot.slice(1) : mot
}

/** La commande sans ses affectations ni ses enrobages (`env`, `command`). */
function appel(commande: Commande) {
  const mots = commande.mots.map(nu)
  let rang = 0
  while (rang < mots.length && (AFFECTATION.test(mots[rang]) || ENROBAGES.has(mots[rang]))) {
    rang++
    if (ENROBAGES.has(mots[rang - 1])) while (mots[rang]?.startsWith("-")) rang++
  }
  return { programme: (mots[rang] ?? "").split("/").at(-1)?.toLowerCase() ?? "", mots: commande.mots.slice(rang) }
}

/** La même commande git, sur une ligne : un mot qu'on ne sait pas lire devient `X`, que le tri hérité juge écrivant. */
function simplifier(mots: readonly string[]) {
  const suite = mots.slice(1).map((mot) => {
    const lu = nu(mot)
    if (MOT_SIMPLE.test(lu)) return lu
    const option = /^(--?[A-Za-z][\w-]*)=/.exec(lu)?.[1]
    return option ? `${option}=X` : "X"
  })
  return ["git", ...suite].join(" ")
}

/** La sous-commande de `git` et ce qui la suit, sans les options écrites avant elle. */
function sousCommande(mots: readonly string[]) {
  for (let rang = 1; rang < mots.length; rang++) {
    const mot = nu(mots[rang])
    if (!mot.startsWith("-")) return { nom: mot.toLowerCase(), suite: mots.slice(rang + 1).map(nu) }
    if (OPTIONS_A_VALEUR.has(mot)) rang++
  }
  return { nom: "", suite: [] }
}

function jointUnServeur(mots: readonly string[]) {
  const { nom, suite } = sousCommande(mots)
  if (nom === "archive") return suite.some((mot) => mot.startsWith("--remote"))
  if (nom !== "remote") return RESEAU.has(nom)
  const geste = suite.find((mot) => !mot.startsWith("-")) ?? ""
  return REMOTE_EN_LIGNE.has(geste) || (geste === "add" && suite.some((mot) => mot === "-f" || mot === "--fetch"))
}

/** Ce que cette ligne demande à l'utilisateur ; `undefined` si `git` n'y écrit pas et n'y joint personne. */
export function besoinDeGit(commandes: readonly Commande[]): Besoin | undefined {
  const appels = commandes.map(appel)
  const git = appels.filter(({ programme }) => programme === "git")
  // `gh` ne fait rien sans son jeton, que le bac garde fermé.
  const gh = appels.some(({ programme }) => programme === "gh")
  if (gh || git.some(({ mots }) => jointUnServeur(mots))) return "serveur"
  return git.some(({ mots }) => mutates(simplifier(mots))) ? "git" : undefined
}

/** Tous les mots d'une commande : une variable ou un `$(…)` compte, sinon il passerait inaperçu. */
export function motsDe(commande: Node) {
  return commande.namedChildren
    .filter((enfant): enfant is Node => enfant !== null)
    .filter((enfant) => enfant.type !== "variable_assignment" && !enfant.type.endsWith("_redirect"))
    .map((enfant) => enfant.text)
}

/** Les commandes de la ligne, telles que l'analyseur les voit. */
export function lire(racine: Node): Commande[] {
  return racine
    .descendantsOfType("command")
    .filter((noeud): noeud is Node => Boolean(noeud))
    .map((noeud) => ({ mots: motsDe(noeud) }))
}
