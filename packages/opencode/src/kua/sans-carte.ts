// kua_change: module de Kua (M12c-c, « plus de carte dans le bac fermé ») : quelles commandes partent sans demander.
//
// Une seule règle change : `bash`, motif `*`, « demander », celle que le moteur écrit d'origine pour l'agent. Elle permet
// quand l'outil qui lance la commande atteste qu'elle partira dans le bac fermé et qu'elle est ordinaire. Toute autre règle,
// de l'utilisateur, d'un mode, du projet ou de la conversation, garde son sens. Un doute donne la carte.
//
// C'est un garde-fou contre l'accident, pas une barrière : un script du projet peut encore effacer dans le projet. Ce qui
// arrête une commande, c'est le bac. Limites connues : KUA.md, « M12c-c ».
import type { Node } from "web-tree-sitter"
import { Wildcard } from "@opencode-ai/core/util/wildcard"
import { pattern } from "@/kilocode/tool/shell-pattern"
import type { Permission } from "@/permission"
import { BashArity } from "@/permission/arity"
import { besoinDeGit, motsDe, type Commande } from "./bac-git"
import type { Droits } from "./droits"

/**
 * Deux clés que ce module est seul à tenir : ni un réglage, ni un message, ni un outil ajouté ne peut les écrire. Elles
 * suivent la règle et la demande dans le moteur, et rien ne les écrit dans un événement, un journal ou la base.
 */
const MARQUE = Symbol()
const ATTESTE = Symbol()

const estDOrigine = ({ permission, pattern, action }: Permission.Rule) =>
  permission === "bash" && pattern === "*" && action === "ask"

/** Marque les règles d'origine sur les commandes. À n'appeler que sur ce que le moteur écrit lui-même, avant toute autre. */
export const marquer = (regles: Permission.Ruleset): Permission.Ruleset =>
  regles.map((regle) => (regle.permission === "bash" ? { ...regle, [MARQUE]: true } : regle))

/** Ce que l'outil atteste : chaque motif ordinaire, avec les commandes qu'il couvre. */
export type Attestes = ReadonlyMap<string, readonly Commande[]>

/** Joint à la demande les motifs que l'outil atteste. Seuls `bash` et `background_process` l'appellent. */
export const attester = <T extends object>(demande: T, motifs: Attestes): T =>
  motifs.size > 0 ? { ...demande, [ATTESTE]: motifs } : demande

// --- Les règles que quelqu'un a écrites -----------------------------------------------------------------------------

/**
 * Le nom sous lequel la conversation d'un sous-agent garde ce que son appelant devait demander pour `bash`. Aucun outil ne
 * demande sous ce nom : ces règles ne permettent ni ne refusent rien, elles empêchent seulement de partir sans carte. Elles
 * s'écrivent dans la base, où nos clés n'existent plus.
 */
const DE_L_APPELANT = "kua_bash_de_l_appelant"
export const deLAppelant = ({ permission }: Permission.Rule) => permission === DE_L_APPELANT

const pourBash = ({ permission }: Permission.Rule) => Wildcard.match("bash", permission)
const rangDOrigine = (regles: Permission.Ruleset) =>
  regles.findLastIndex((regle) => MARQUE in regle && estDOrigine(regle))
/** Celles qui suivent la règle d'origine sur les commandes, et que le moteur n'a pas posées avec elle. */
const ecrites = (regles: Permission.Ruleset) =>
  regles.slice(rangDOrigine(regles) + 1).filter((regle) => pourBash(regle) && !(MARQUE in regle))

/** Tout ce qui s'applique à cet appel. */
export interface EnVigueur {
  /** L'agent, puis la conversation ; un sous-agent y trouve ce que son appelant devait demander. */
  readonly regles: Permission.Ruleset
  /** Chacune lue seule : le projet demande en plus, sans rien permettre. */
  readonly projet?: readonly Permission.Ruleset[]
  /** Les « toujours » de l'utilisateur : ils lèvent toute autre règle. */
  readonly accords: Permission.Ruleset
}

/**
 * Cette règle qui demande laisse-t-elle partir ce motif sans carte ? Oui si l'outil l'atteste, et si aucune règle écrite ne
 * demande ni ne refuse la commande, lue à partir de n'importe lequel de ses mots.
 */
export function permisSansCarte(regle: Permission.Rule, demande: object, motif: string, enVigueur: EnVigueur) {
  if (!(MARQUE in regle) || !estDOrigine(regle)) return false
  // as : `attester` est seul à tenir cette clé, et n'y range que cela.
  const attestes = ATTESTE in demande ? (demande[ATTESTE] as Attestes) : undefined
  const commandes = attestes?.get(motif)
  if (!commandes) return false
  const { regles, projet = [], accords } = enVigueur
  const listes = [[...regles.filter(deLAppelant), ...ecrites(regles)], ...projet.map((liste) => liste.filter(pourBash))].filter(
    (liste) => liste.some(({ action }) => action !== "allow"),
  )
  // Personne n'a rien demandé : rien à relire.
  if (listes.length === 0) return true
  const lectures = [motif, ...commandes.flatMap(lecturesDe)]
  return listes.every((liste) => {
    const toutes = [...liste, ...accords.filter(pourBash)]
    return lectures.every((lecture) => {
      const derniere = toutes.findLast((une) => Wildcard.match(lecture, une.pattern))
      return !derniere || derniere.action === "allow"
    })
  })
}

// --- Lire une commande mot à mot ------------------------------------------------------------------------------------

const nu = (mot: string) => mot.replace(/["'\\]/g, "")
/** `/bin/rm`, `RM` (le disque d'un Mac ignore la casse) et `rimraf@5` nomment le même programme. */
const nomDe = (mot: string) => (mot.split("/").at(-1) ?? "").replace(/(.)@.*$/, "$1").toLowerCase()
/** Un mot, ou un signe qui en sépare deux. */
const MOT_OU_SIGNE = /[^\s;&|()<>`$={},:!]+|[;&|()<>`$={},:!]/g
/** Un argument peut porter une ligne entière (`trap 'rm x' EXIT`) : on le lit mot à mot. */
const decouper = (mot: string) => nu(mot).match(MOT_OU_SIGNE) ?? []

/**
 * La commande, lue à partir de chacun de ses mots : `env CI=1 /usr/bin/npm install x` se lit aussi `npm install x`. Une ligne
 * portée par un argument s'arrête où elle s'arrête : `'npm test; ls'` se lit `npm test`.
 */
function lecturesDe({ mots }: Commande): string[] {
  const nus = mots.map(nu)
  const lectures = nus.flatMap((mot, rang) => {
    const suite = nus.slice(rang + 1).map((autre) => ` ${autre}`).join("")
    return [...mot.matchAll(MOT_OU_SIGNE)].flatMap(({ 0: premier, index }) => {
      const reste = mot.slice(index + premier.length)
      const fin = /\s/.test(mot) ? reste.split(/[;&|()`\n]/, 1)[0]! : reste + suite
      return [premier + fin, nomDe(premier) + fin]
    })
  })
  return [...new Set(lectures.map((lecture) => lecture.replace(/\s+/g, " ").trim()))]
}

// --- Ce qui n'est pas ordinaire -------------------------------------------------------------------------------------

/**
 * Ceux qui ne font que lire, chercher ou écrire à l'écran : un mot de leurs arguments est un texte, jamais un geste. Courte
 * exprès : n'y entre que ce que l'agent lance sans cesse, et qui ne sait ni lancer ni écrire un fichier par une option
 * courante (ni `find`, ni `sort`, ni `sed`, ni `awk`). Pour tout autre programme, le mot suffit à donner la carte.
 */
const LECTEURS = new Set(["cat", "head", "tail", "wc", "ls", "grep", "rg", "diff", "echo", "printf"])

/** Ces mots seuls peuvent se garder par « toujours » : `find *` ou `xargs *` permettrait tout le reste. */
const EFFACER_EN_CLAIR = new Set(["rm", "rmdir", "unlink"])
const EFFACER = new Set([...EFFACER_EN_CLAIR, "shred", "truncate", "rimraf", "-delete"])
const OPTION_QUI_EFFACE = /^--del(?:ete(?:-.*)?)?$/
/** `Release` en capitale (Xcode, CMake) et `--release` (Cargo) nomment un mode de construction, pas un envoi. */
const PUBLIER = /[Dd]eploy|[Pp]ublish|(?<![a-z])release(?![a-z])/
const FICHIER_D_ESSAI = /\.(?:test|spec)\.[a-z]+$/i
const SHELL = /^(?:ba|z|da|k|c|tc|fi)?sh$/
/** Une option courte et sans valeur (`-x`), ou `--` : ni `-c`, ni `-s`, ni `-o`, qui prend le mot suivant. */
const OPTION_SIMPLE = /^-(?:-|[^-cso]+)$/i
/** Un chemin qui se lit d'ici ; ce qui vient de `/dev` n'est pas un fichier de script. */
const SCRIPT = /^(?!\/dev\/)[\w.~/][\w.~/@%+-]*$/

const efface = (mots: readonly string[], noms: readonly string[]) =>
  noms.some((nom) => EFFACER.has(nom)) ||
  mots.some((mot) => OPTION_QUI_EFFACE.test(mot)) ||
  (noms.includes("git") && noms.includes("clean"))

const publie = (mots: readonly string[]) =>
  mots.some((mot) => mot !== "--release" && !FICHIER_D_ESSAI.test(mot) && PUBLIER.test(mot))

/** Un shell lancé sur un fichier de script. Sinon, il exécute une ligne reçue : son argument, ou ce qu'on lui envoie. */
const surUnScript = (suite: readonly string[]) => SCRIPT.test(suite.find((mot) => !OPTION_SIMPLE.test(mot)) ?? "")

/** Une ligne cachée dans une autre : ce qui se fera ne se lit pas ici. */
const cache = (mots: readonly string[], noms: readonly string[]) =>
  noms.includes("eval") || noms.some((nom, rang) => SHELL.test(nom) && !surUnScript(mots.slice(rang + 1)))

/** Ni effacer, ni publier, ni cacher une autre ligne. */
export function ordinaire({ mots }: Commande) {
  const programme = nu(mots[0] ?? "")
  // Un programme que seul le shell saura nommer.
  if (!programme || /[$`*?{]/.test(programme)) return false
  if (LECTEURS.has(programme)) return true
  const lus = mots.flatMap(decouper)
  const noms = lus.map(nomDe)
  return !efface(lus, noms) && !publie(lus) && !cache(lus, noms)
}

/** Un fichier de secrets nommé dans la ligne ; `process.env.X` n'en est pas un, ni un modèle à remplir. */
const SECRETS = /(?<!\b(?:process|meta))\.env(?:rc)?(?![a-z0-9]|\.(?:example|sample|template)(?![\w.-]))/i
export const nommeUnSecret = (ligne: string) => SECRETS.test(nu(ligne))

// --- Le jugement d'une ligne ----------------------------------------------------------------------------------------

/** Une commande de la ligne, et les motifs sous lesquels l'outil la demande. */
export interface Lue extends Commande {
  readonly motifs: readonly string[]
}
export interface Ligne {
  readonly texte: string
  readonly commandes: readonly Lue[]
  /** Ce que l'analyseur n'a pas su découper. */
  readonly perdus: readonly string[]
}

/** Une commande, telle que Kilo la demande. */
export function lireCommande(noeud: Node): Lue {
  const racine = noeud.parent?.type === "redirected_statement" ? noeud.parent : noeud
  return { mots: motsDe(noeud), motifs: [pattern(noeud, "bash", racine.text.trim())] }
}

/** Tout ce que cette ligne demande. */
export const motifsDe = ({ commandes, perdus }: Ligne) => [...commandes.flatMap(({ motifs }) => motifs), ...perdus]

/** Les motifs qui partent sans carte : ceux dont toutes les commandes sont ordinaires, si la ligne ne nomme aucun secret. */
export function motifsOrdinaires({ texte, commandes, perdus }: Ligne): Attestes {
  if (nommeUnSecret(texte)) return new Map()
  const reserves = new Set([...perdus, ...commandes.filter((une) => !ordinaire(une)).flatMap(({ motifs }) => motifs)])
  const ordinaires = [...new Set(commandes.flatMap(({ motifs }) => motifs))].filter((motif) => !reserves.has(motif))
  return new Map(ordinaires.map((motif) => [motif, commandes.filter(({ motifs }) => motifs.includes(motif))]))
}

/** Ce que « toujours » peut garder : tout si la ligne est ordinaire ; sinon, seulement effacer en clair. */
export function toujours({ texte, commandes }: Ligne, proposes: readonly string[]): string[] {
  if (commandes.every(ordinaire) && !nommeUnSecret(texte)) return [...proposes]
  return proposes.filter((motif) => EFFACER_EN_CLAIR.has(motif.split(" ", 1)[0]!))
}

/**
 * Un programme en arrière-plan se demande par sa ligne entière, et par chacune de ses commandes comme dans `bash`. Git n'a
 * pas ici la question qu'il a dans `bash` : la ligne garde la sienne.
 */
export const ligneEntiere = ({ texte, commandes, perdus }: Ligne): Ligne => ({
  texte,
  commandes: commandes.map(({ mots, motifs }) => ({ mots, motifs: [texte, ...motifs] })),
  perdus: besoinDeGit(commandes) ? [...perdus, texte] : perdus,
})

/**
 * Ce que « toujours » propose pour elle : son début, qui vaut pour la ligne ; et, si elle est ordinaire, chacune de ses
 * commandes, comme dans `bash`. Sans elles, la question reviendrait à chaque lancement.
 */
export const proposesEnFond = ({ commandes }: Ligne, deLaLigne: string) => [
  ...new Set([
    deLaLigne,
    ...(commandes.every(ordinaire) ? commandes.map(({ mots }) => `${BashArity.prefix([...mots]).join(" ")} *`) : []),
  ]),
]

// --- Un sous-agent --------------------------------------------------------------------------------------------------

/**
 * Ce que le sous-agent de cet appelant suivra : les règles que quelqu'un a écrites pour l'appelant, et celles que l'appelant
 * suit déjà. Un refus y devient une question : l'appelant n'aurait pas lancé cette commande, son sous-agent la demande.
 */
export function reglesASuivre(appelant: Droits, conversation: Permission.Ruleset): Permission.Rule[] {
  const enTete =
    rangDOrigine(appelant.regles) < 0
      ? [{ permission: DE_L_APPELANT, pattern: "*", action: "ask" as const }]
      : conversation.filter(deLAppelant)
  const suivies = [
    ...enTete,
    ...ecrites(appelant.regles),
    ...conversation.filter(pourBash),
    // Le projet peut demander en plus, jamais permettre.
    ...appelant.projet.flat().filter((regle) => pourBash(regle) && regle.action !== "allow"),
  ].map(
    ({ pattern, action }): Permission.Rule => ({
      permission: DE_L_APPELANT,
      pattern,
      action: action === "allow" ? "allow" : "ask",
    }),
  )
  // La dernière gagne : de deux règles égales, la seconde reste. Avant la première question, rien ne sert.
  const uniques = suivies.filter(
    (regle, rang) => !suivies.slice(rang + 1).some((autre) => autre.pattern === regle.pattern && autre.action === regle.action),
  )
  const premiere = uniques.findIndex(({ action }) => action === "ask")
  return premiere < 0 ? [] : uniques.slice(premiere)
}
