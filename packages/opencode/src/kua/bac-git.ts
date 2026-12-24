// kua_change: module de Kua (M12a, « le bac à sable ») : reconnaître une commande qui a besoin de `.git` ou des clés.
//
// La lecture se fait sur les commandes que l'analyseur a trouvées, pas sur le texte : un message de plusieurs lignes ou
// un `$(cat <<EOF …)` n'empêche plus de reconnaître `git commit`. Dans le doute, on demande. Se tromper ici n'ouvre
// rien : la commande tourne toujours dans le bac, et l'accord n'y ouvre que `.git` et, sous conditions, les clés.
import type { Node } from "web-tree-sitter"
import { mutates } from "@/kilocode/sandbox/git"

/** Ce que l'accord de l'utilisateur ouvre, en plus de `.git`. */
export interface AccordGit {
  /** Clés et agent SSH, jetons de `git` : pour joindre un serveur. */
  readonly ssh: boolean
  /** Les réglages de `gh`, où vit son jeton. */
  readonly gh: boolean
}

export interface Commande {
  /** Le texte entier de la commande, affectations comprises. */
  readonly texte: string
  /** Le programme et ses arguments, tels qu'écrits. */
  readonly mots: readonly string[]
}

const RESEAU = new Set(["push", "pull", "fetch", "clone", "ls-remote", "submodule", "lfs"])
/** Dans une ligne qui reçoit les clés, seulement ces sous-commandes de `git` : aucune ne lit un fichier désigné. */
const ORDINAIRES = new Set([
  "push",
  "pull",
  "fetch",
  "clone",
  "ls-remote",
  "lfs",
  "add",
  "branch",
  "checkout",
  "commit",
  "log",
  "merge",
  "remote",
  "rev-parse",
  "stash",
  "status",
  "switch",
  "tag",
])
/** Options longues qui font lancer un programme, ou lire un fichier désigné ; `git` les accepte aussi abrégées. */
const LONGUES_RISQUEES = [
  "--config",
  "--config-env",
  "--config-file",
  "--exec",
  "--exec-path",
  "--file",
  "--git-dir",
  "--pathspec-from-file",
  "--receive-pack",
  "--template",
  "--upload-pack",
  "--work-tree",
  // gh
  "--body-file",
  "--input",
  "--notes-file",
  "--recover",
]
/** Les courtes, seules, groupées (`-aF`) ou collées à leur valeur (`-x./x`). */
const COURTES_RISQUEES = /^-[A-Za-z]*[cxFt]/
const COURTES_RISQUEES_CLONE = /^-[A-Za-z]*u/
const COURTES_RISQUEES_GH = /^-[A-Za-z]*[FT]/
/** Sous-commandes de `gh` qui n'envoient aucun fichier et ne lancent aucun programme. */
const GH_ORDINAIRES = new Set(["issue", "label", "pr", "repo", "run", "search", "status", "workflow"])

function longueRisquee(mot: string) {
  if (!mot.startsWith("--") || mot === "--") return false
  const nom = mot.split("=", 1)[0]
  return LONGUES_RISQUEES.some((option) => option.startsWith(nom))
}
const MESSAGES = new Set(["-m", "--message", "-am"])
const INOFFENSIFS = new Set(["echo", "printf", "true", "pwd"])
const ENROBAGES = new Set(["command", "env", "exec", "nohup", "time"])
const AFFECTATION = /^[A-Za-z_][A-Za-z0-9_]*\+?=/
const MOT_SIMPLE = /^[\w@%+=:,./~^{}-]+$/
/** Redirections sans effet hors de la commande : `2>&1`, `>/dev/null`. */
const REDIRECTION_SANS_EFFET = /^(\d?>&\d|&?\d?>{1,2}\s*\/dev\/null)$/
/** Un mot qui désigne un endroit hors du projet, ou qu'on ne sait pas lire. */
const AILLEURS = /(^|=|:)[~/]|(^|[=/])\.\.(\/|$)|\$|`/

function nu(mot: string) {
  const premier = mot[0]
  if (mot.length >= 2 && (premier === '"' || premier === "'") && mot.at(-1) === premier) return mot.slice(1, -1)
  return mot.startsWith("\\") ? mot.slice(1) : mot
}

interface Appel {
  readonly programme: string
  readonly mots: readonly string[]
  /** Vrai si la commande porte des affectations ou un enrobage (`env`, `command`). */
  readonly habillee: boolean
}

function appel(commande: Commande): Appel {
  const mots = commande.mots.map(nu)
  let rang = 0
  while (rang < mots.length && (AFFECTATION.test(mots[rang]) || ENROBAGES.has(mots[rang]))) {
    rang++
    if (ENROBAGES.has(mots[rang - 1])) while (mots[rang]?.startsWith("-")) rang++
  }
  return {
    programme: (mots[rang] ?? "").split("/").at(-1)?.toLowerCase() ?? "",
    mots: commande.mots.slice(rang),
    habillee: rang > 0 || AFFECTATION.test(commande.texte.trim()),
  }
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

const OPTIONS_A_VALEUR = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"])

function sousCommande(mots: readonly string[]) {
  for (let rang = 1; rang < mots.length; rang++) {
    const mot = nu(mots[rang])
    if (!mot.startsWith("-")) return mot.toLowerCase()
    if (OPTIONS_A_VALEUR.has(mot)) rang++
  }
  return undefined
}

/** Peut-on ouvrir les clés à côté de cette commande ? Seulement si l'on sait qu'elle ne les lira pas elle-même. */
function sure(commande: Commande, { programme, mots, habillee }: Appel, dansLeProjet: (chemin: string) => boolean) {
  const arguments_ = mots.slice(1)
  if (habillee) return false
  if (programme === "cat") return arguments_.length === 0
  if (INOFFENSIFS.has(programme)) return !arguments_.some((mot) => /[$`]/.test(mot))
  if (programme === "cd") return arguments_.length === 1 && dansLeProjet(nu(arguments_[0]))
  if (nu(commande.mots[0] ?? "") !== programme) return false
  const sous = sousCommande(mots) ?? ""
  if (programme === "gh")
    return (
      GH_ORDINAIRES.has(sous) &&
      !arguments_.map(nu).some((mot) => longueRisquee(mot) || COURTES_RISQUEES_GH.test(mot))
    )
  if (programme !== "git" || !ORDINAIRES.has(sous)) return false
  return arguments_.every((mot, rang) => {
    if (rang > 0 && MESSAGES.has(arguments_[rang - 1])) return true
    const lu = nu(mot).replace(/^(https|ssh):\/\//, "")
    if (longueRisquee(lu) || COURTES_RISQUEES.test(lu)) return false
    if (sous === "clone" && COURTES_RISQUEES_CLONE.test(lu)) return false
    return !lu.startsWith("ext::") && !AILLEURS.test(lu)
  })
}

export interface Lecture {
  readonly commandes: readonly Commande[]
  /** Les redirections de la ligne, telles qu'écrites. */
  readonly redirections: readonly string[]
  /** Vrai si l'analyseur n'a pas tout compris. */
  readonly erreur: boolean
}

/** L'accord à demander pour cette ligne ; `undefined` si `git` n'y écrit pas. */
export function accordNecessaire(
  lecture: Lecture,
  dansLeProjet: (chemin: string) => boolean,
): AccordGit | undefined {
  const appels = lecture.commandes.map((commande) => ({ commande, lu: appel(commande) }))
  const git = appels.filter(({ lu }) => lu.programme === "git")
  const gh = appels.some(({ lu }) => lu.programme === "gh")
  const reseau = git.some(({ lu }) => RESEAU.has(sousCommande(lu.mots) ?? ""))
  if (!gh && !reseau && !git.some(({ lu }) => mutates(simplifier(lu.mots)))) return undefined
  const cles =
    !lecture.erreur &&
    lecture.redirections.every((texte) => REDIRECTION_SANS_EFFET.test(texte.trim())) &&
    appels.every(({ commande, lu }) => sure(commande, lu, dansLeProjet))
  return { ssh: cles && reseau, gh: cles && gh }
}

/** Tous les mots d'une commande : une variable ou un `$(…)` compte, sinon il passerait inaperçu. */
function motsDe(commande: Node) {
  return commande.namedChildren
    .filter((enfant): enfant is Node => enfant !== null)
    .filter((enfant) => enfant.type !== "variable_assignment" && !enfant.type.endsWith("_redirect"))
    .map((enfant) => enfant.text)
}

/** Un texte `<<EOF` sans guillemets exécute les `$(…)` qu'il contient. */
function texteQuiExecute(noeud: Node) {
  return !/^<<-?\s*['"\\]/.test(noeud.text) && /\$\(|`/.test(noeud.text)
}

/** La ligne telle que l'analyseur la voit. */
export function lire(racine: Node): Lecture {
  const noeuds = (type: string) => racine.descendantsOfType(type).filter((noeud): noeud is Node => Boolean(noeud))
  return {
    commandes: noeuds("command").map((noeud) => ({ texte: noeud.text, mots: motsDe(noeud) })),
    redirections: [...noeuds("file_redirect"), ...noeuds("herestring_redirect")].map((noeud) => noeud.text),
    erreur: racine.hasError || noeuds("heredoc_redirect").some(texteQuiExecute),
  }
}
