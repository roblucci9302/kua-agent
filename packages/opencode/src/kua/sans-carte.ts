// kua_change: module de Kua (M12c-c, « plus de carte dans le bac fermé ») : quelles commandes partent sans demander.
//
// Une seule règle change : `bash`, motif `*`, « demander », celle que le moteur écrit d'origine pour l'agent. Elle permet
// quand l'outil qui lance la commande atteste qu'elle partira dans le bac fermé et qu'elle est ordinaire. Toute autre règle,
// de l'utilisateur, d'un mode, du projet ou de la conversation, garde son sens. Un doute donne la carte.
//
// C'est un garde-fou contre l'accident, pas une barrière : un script du projet peut encore effacer dans le projet. Ce qui
// arrête une commande, c'est le bac. Limites connues : KUA.md, « M12c-c ».
import type { Permission } from "@/permission"
import { besoinDeGit, type Commande } from "./bac-git"

/**
 * Deux clés que ce module est seul à tenir : ni un réglage, ni un message, ni un outil ajouté ne peut les écrire. Elles
 * suivent la règle et la demande dans le moteur, et rien ne les écrit dans un événement, un journal ou la base.
 */
const MARQUE = Symbol()
const ATTESTE = Symbol()

const estDOrigine = ({ permission, pattern, action }: Permission.Rule) =>
  permission === "bash" && pattern === "*" && action === "ask"

/** Marque la règle d'origine. À n'appeler que sur les règles que le moteur écrit lui-même, avant toute autre. */
export const marquer = (regles: Permission.Ruleset): Permission.Ruleset =>
  regles.map((regle) => (estDOrigine(regle) ? { ...regle, [MARQUE]: true } : regle))

/** Joint à la demande les motifs que l'outil atteste. Seuls `bash` et `background_process` l'appellent. */
export const attester = <T extends object>(demande: T, motifs: ReadonlySet<string>): T =>
  motifs.size > 0 ? { ...demande, [ATTESTE]: motifs } : demande

/** Cette règle qui demande laisse-t-elle partir ce motif sans carte ? */
export function permisSansCarte(regle: Permission.Rule, demande: object, motif: string) {
  if (!(MARQUE in regle) || !estDOrigine(regle)) return false
  const motifs = ATTESTE in demande ? demande[ATTESTE] : undefined
  return motifs instanceof Set && motifs.has(motif)
}

// --- Ce qui n'est pas ordinaire -------------------------------------------------------------------------------------

/** Ces mots seuls peuvent se garder par « toujours » : `find *` ou `xargs *` permettrait tout le reste. */
const EFFACER_EN_CLAIR = new Set(["rm", "rmdir", "unlink"])
const EFFACER = new Set([...EFFACER_EN_CLAIR, "shred", "truncate", "rimraf", "-delete"])
const PUBLIER = new Set(["publish", "deploy", "release"])
const SHELL = /^(?:ba|z|da|k|c|tc|fi)?sh$/
const AVEC_UNE_LIGNE = /^-[a-z]*c[a-z]*$/i
/** `scripts/deploy.ts` donné à lire n'est pas un envoi ; lancé, si. Un script de shell se lance. */
const FICHIER = /\.(?!(?:ba|z|da|k|c|tc|fi)?sh$|command$)[a-z][a-z0-9]*$/i
const LANCEURS = new Set(["node", "bun", "deno", "tsx", "ts-node", "python", "python3", "ruby", "php", "perl", "run"])

const nu = (mot: string) => mot.replace(/["'\\]/g, "")
/** `/bin/rm`, `RM` (le disque d'un Mac ignore la casse) et `rimraf@5` nomment le même programme. */
const nomDe = (mot: string) => (mot.split("/").at(-1) ?? "").replace(/(.)@.*$/, "$1").toLowerCase()
const option = (mot: string) => mot.startsWith("-")

const efface = (mots: readonly string[], noms: readonly string[]) =>
  noms.some((nom, rang) => EFFACER.has(nom) || mots[rang]!.startsWith("--delete")) ||
  (noms.includes("git") && noms.includes("clean"))

function publie(mots: readonly string[], noms: readonly string[]) {
  return mots.some((mot, rang) => {
    if (option(mot) || !mot.split(/[^a-z]+/).some((partie) => PUBLIER.has(partie))) return false
    const avant = mots.slice(0, rang).findLastIndex((autre) => !option(autre))
    const lance = avant < 0 || LANCEURS.has(noms[avant]!)
    return lance || !FICHIER.test(mot)
  })
}

/** Une ligne cachée dans une autre, ou un programme que seul le shell saura nommer : ce qui se fera ne se lit pas ici. */
function cache(mots: readonly string[], noms: readonly string[]) {
  if (/[$`*?{]/.test(mots[0] ?? "") || noms.includes("eval")) return true
  const shell = noms.findIndex((nom) => SHELL.test(nom))
  if (shell < 0) return false
  const suite = mots.slice(shell + 1)
  return suite.some((mot) => AVEC_UNE_LIGNE.test(mot)) || suite.every(option)
}

/** Ni effacer, ni publier, ni cacher une autre ligne. */
export function ordinaire({ mots }: Commande) {
  const nus = mots.map(nu)
  const noms = nus.map(nomDe)
  return nus.length > 0 && !efface(nus, noms) && !publie(nus, noms) && !cache(nus, noms)
}

/** Un fichier de secrets nommé dans la ligne ; `process.env.X` n'en est pas un, ni un modèle à remplir. */
const SECRETS = /(?<!\b(?:process|meta))\.env(?:rc)?(?![a-z0-9]|\.(?:example|sample|template)(?![\w.-]))/i
export const nommeUnSecret = (ligne: string) => SECRETS.test(nu(ligne))

// --- Le jugement d'une ligne ----------------------------------------------------------------------------------------

/** Une commande de la ligne, et le motif sous lequel l'outil la demande. */
export interface Lue extends Commande {
  readonly motif: string
}
export interface Ligne {
  readonly texte: string
  readonly commandes: readonly Lue[]
  /** Ce que l'analyseur n'a pas su découper. */
  readonly perdus: readonly string[]
}

/** Les motifs qui partent sans carte : ceux dont toutes les commandes sont ordinaires, si la ligne ne nomme aucun secret. */
export function motifsOrdinaires({ texte, commandes, perdus }: Ligne): Set<string> {
  if (nommeUnSecret(texte)) return new Set()
  const reserves = new Set([...perdus, ...commandes.filter((une) => !ordinaire(une)).map(({ motif }) => motif)])
  return new Set(commandes.map(({ motif }) => motif).filter((motif) => !reserves.has(motif)))
}

/** Ce que « toujours » peut garder : tout si la ligne est ordinaire ; sinon, seulement effacer en clair. */
export function toujours({ texte, commandes }: Ligne, proposes: readonly string[]): string[] {
  if (commandes.every(ordinaire) && !nommeUnSecret(texte)) return [...proposes]
  return proposes.filter((motif) => EFFACER_EN_CLAIR.has(motif.split(" ", 1)[0]!))
}

/**
 * Un programme en arrière-plan se demande par sa ligne entière. Ce qui n'y est pas ordinaire se demande aussi par son propre
 * motif : une règle qui permet `ls *` ne permet pas `ls; rm x`. Git n'a pas ici la question qu'il a dans `bash`.
 */
export function ligneEntiere({ texte, commandes, perdus }: Ligne) {
  const reserves = commandes.filter((une) => !ordinaire(une))
  const ligne: Ligne = {
    texte,
    commandes: [...commandes.map(({ mots }) => ({ mots, motif: texte })).filter(ordinaire), ...reserves],
    perdus: besoinDeGit(commandes) ? [...perdus, texte] : perdus,
  }
  return { ligne, motifs: [...new Set([texte, ...reserves.map(({ motif }) => motif), ...perdus])] }
}
