// kua_change: module de Kua (M12c-c, « plus de carte dans le bac fermé ») : quelles commandes partent sans demander.
//
// Deux règles d'origine changent de sens. `bash`, motif `*`, « demander » : elle permet quand l'outil qui lance la commande
// atteste qu'elle partira dans le bac fermé et qu'elle est ordinaire. Une permission large (`cat *`, `cp *`…) : elle demande
// quand une règle écrite, qui demande ou refuse, a tous ses mots dans la ligne entière. Toute autre règle, de l'utilisateur,
// d'un mode, du projet ou de la conversation, garde son sens. Un doute donne la carte.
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
 * Trois clés que ce module est seul à tenir : ni un réglage, ni un message, ni un outil ajouté ne peut les écrire. Elles
 * suivent la règle et la demande dans le moteur, et rien ne les écrit dans un événement, un journal ou la base.
 */
const MARQUE = Symbol()
const ATTESTE = Symbol()
/** Sur une permission devenue une question. */
const CEDEE = Symbol()

const estDOrigine = ({ permission, pattern, action }: Permission.Rule) =>
  permission === "bash" && pattern === "*" && action === "ask"

/** Marque les règles d'origine sur les commandes. À n'appeler que sur ce que le moteur écrit lui-même. */
export const marquer = (regles: Permission.Ruleset): Permission.Ruleset =>
  regles.map((regle) => (regle.permission === "bash" ? { ...regle, [MARQUE]: true } : regle))
/** La même règle, écrite par le moteur et par quelqu'un, en fait deux : la seconde seule fait céder une permission. */
export const estDuMoteur = (regle: Permission.Rule) => MARQUE in regle
/** La règle telle que quelqu'un l'écrirait : notre marque ne sort pas du moteur. */
export function sansMarque(regle: Permission.Rule): Permission.Rule {
  if (!(MARQUE in regle)) return regle
  const { [MARQUE]: _, ...nue } = regle
  return nue
}

/** Atteste que cette ligne, lue par l'outil, partira dans le bac fermé. Seuls `bash` et `background_process` l'appellent. */
export const attester = <T extends object>(demande: T, ligne: Ligne): T => ({ ...demande, [ATTESTE]: ligne })

/** Les motifs larges que le moteur permet d'origine (`cat *`), et ceux qu'il y garde par une question (`cat *.env*`). */
const LARGES = new Set<string>()
const GARDES = new Set<string>()
/** Donnés à son chargement par le module qui les écrit. */
export function motifsDOrigine(...listes: readonly Readonly<Record<string, Permission.Action>>[]) {
  for (const [motif, action] of listes.flatMap((liste) => Object.entries(liste))) {
    if (action === "ask") GARDES.add(motif)
    // `cat .env.example` nomme une commande précise : ce n'est pas une permission large.
    if (action === "allow" && motif.endsWith(" *")) LARGES.add(motif)
  }
}

// --- Les règles que quelqu'un a écrites -----------------------------------------------------------------------------

/**
 * Le nom sous lequel la conversation d'un sous-agent garde ce que son appelant devait demander pour `bash`. Aucun outil ne
 * demande sous ce nom : ces règles ne permettent ni ne refusent rien, elles empêchent seulement de partir sans carte. Elles
 * s'écrivent dans la base, où nos clés n'existent plus.
 */
const DE_L_APPELANT = "kua_bash_de_l_appelant"
export const deLAppelant = ({ permission }: Permission.Rule) => permission === DE_L_APPELANT

/** Les règles écrites qui demandent ou refusent une commande ; celles du moteur portent la marque. */
const quiDemandent = (regles: Permission.Ruleset) =>
  regles.filter(
    (regle) =>
      regle.action !== "allow" && !(MARQUE in regle) && (deLAppelant(regle) || Wildcard.match("bash", regle.permission)),
  )

/** Tel que le shell le lira, une fois les guillemets et les barres enlevés. */
export const sansGuillemets = (texte: string) => texte.replace(/\\\n|["'\\]/g, "")
const nu = (mot: string) => mot.replace(/["'\\]/g, "")

/** Ceux qui font jouer au shell lui-même un texte ou un nom que l'analyseur ne lit pas comme une commande. */
export const JOUENT_UN_TEXTE: ReadonlySet<string> = new Set(
  ["eval", "source", ".", "trap", "alias", "command", "builtin", "time", "coproc"].concat(
    ["-", "noglob", "nocorrect", "repeat", "emulate"], // zsh
  ),
)
const finDuChemin = (mot: string) => (mot.split("/").at(-1) ?? "").toLowerCase()
const UNE_LETTRE = /[\p{L}\p{N}]/u
/** Le dernier dossier d'un chemin qui finit par `/`. */
const dossierDuBout = (mot: string) => mot.toLowerCase().split("/").findLast((nom) => UNE_LETTRE.test(nom)) ?? ""
const motsReduits =
  (reduire: (mot: string) => string) =>
  ({ pattern }: Permission.Rule) =>
    nu(pattern)
      .split(/[\s*?]+/)
      .map(reduire)
      .filter((mot) => mot !== "")
/** Les mots d'une règle, sans jokers ni chemins : `~/outils/x.sh *` se réduit à `x.sh`, `cat secrets/*` à `cat`, `*` à rien. */
const sansDossier = motsReduits(finDuChemin)
/**
 * Les mêmes, et le dossier du bout : `cat secrets/*` donne `cat` et `secrets`. Pour les permissions d'origine seulement, sinon
 * tous les `cat` demanderaient. Ailleurs, un mot de plus laisserait partir une ligne qui touche ce dossier sans le nommer.
 */
const avecDossier = motsReduits((mot) => finDuChemin(mot) || dossierDuBout(mot))

/** Les règles écrites qui demandent ou refusent, et qui ont tous leurs mots dans la ligne entière, telle que l'outil l'a reçue. */
function quiNomment(ligne: string, enVigueur: Permission.Ruleset, lire: typeof sansDossier) {
  const texte = nu(ligne).toLowerCase()
  return quiDemandent(enVigueur).filter((une) => lire(une).every((mot) => texte.includes(mot)))
}

/** Une règle écrite nomme-t-elle cette ligne ? Une règle sans aucun mot (`*`, `*>*`) ne nomme rien. */
const nommee = (ligne: string | undefined, enVigueur: Permission.Ruleset, lire: typeof sansDossier) =>
  ligne !== undefined &&
  quiNomment(ligne, enVigueur, lire).some((une) => lire(une).some((mot) => UNE_LETTRE.test(mot)))

/**
 * Une règle « demander » de même motif qu'une garde du moteur (`cat *.env*`) : elle ne fait rien céder, quel qu'en soit
 * l'auteur. Rien ne distingue celle qu'un style de travail recopie de celle que l'utilisateur écrit lui-même.
 */
const recopiee = (regle: Permission.Rule) =>
  regle.action === "ask" && GARDES.has(regle.pattern) && !deLAppelant(regle)

/**
 * Cette permission lève-t-elle cette règle ? Oui si quelqu'un l'a écrite après elle, et aussi précise ou plus : `git log *`
 * après `git *`, ou un « toujours ». `cp *` ne lève pas `cp *prod*`. Une permission absente de la liste ne lève rien.
 */
const leve = (permission: Permission.Rule, regle: Permission.Rule, enVigueur: Permission.Ruleset) =>
  !(MARQUE in permission) &&
  Wildcard.match(permission.pattern, regle.pattern) &&
  enVigueur.lastIndexOf(regle) < enVigueur.lastIndexOf(permission)

/**
 * La réponse à une commande, une fois lue la ligne d'où elle vient : une permission large d'origine, quel que soit celui qui
 * l'a écrite (les styles de travail la recopient), devient la même avec « demander » si une règle écrite nomme la ligne.
 * `enVigueur` : toutes les règles qui s'appliquent, dans leur ordre.
 */
export function ceder(regle: Permission.Rule, ligne: string | undefined, enVigueur: Permission.Ruleset): Permission.Rule {
  if (regle.action !== "allow" || !LARGES.has(regle.pattern)) return regle
  if (!nommee(ligne, enVigueur.filter((une) => !recopiee(une) && !leve(regle, une, enVigueur)), avecDossier)) return regle
  const cedee = { ...regle, action: "ask" as const, [CEDEE]: true }
  return cedee
}

/**
 * Cette question naît-elle d'une règle écrite qui nomme la ligne, et non de celle qui a répondu ? « Toujours » s'écrirait
 * alors après la règle précise, et la dernière gagne : il ne se propose pas.
 */
export const neeDUneRegle = (regle: Permission.Rule, ligne: string | undefined, enVigueur: Permission.Ruleset) =>
  CEDEE in regle ||
  (MARQUE in regle &&
    estDOrigine(regle) &&
    [sansDossier, avecDossier].some((lire) => nommee(ligne, enVigueur, lire)))

/**
 * Cette règle qui demande laisse-t-elle partir ce motif sans carte ? Oui si l'outil atteste qu'il est ordinaire, et si aucune
 * règle écrite qui demande ou refuse n'a tous ses mots dans la ligne entière, telle que l'outil l'a reçue. Rien ne lève
 * cela : une permission ou un « toujours » a déjà répondu quand il nomme la commande telle qu'elle est écrite. `enVigueur` :
 * toutes les règles qui s'appliquent, sans ordre. Une garde d'origine (`cat *.env*`) laisse partir la ligne si elle n'y
 * a pris pour un fichier que `os.environ` ou `process.env`.
 */
export function permisSansCarte(regle: Permission.Rule, demande: object, motif: string, enVigueur: Permission.Ruleset) {
  if (!(MARQUE in regle)) return false
  // as : `attester` est seul à tenir cette clé, et n'y range que cela.
  const ligne = ATTESTE in demande ? (demande[ATTESTE] as Ligne) : undefined
  if (!ligne || !motifsOrdinaires(ligne).includes(motif)) return false
  if (!estDOrigine(regle) && !(GARDES.has(regle.pattern) && sansFichierEnv(ligne.texte))) return false
  return quiNomment(ligne.texte, enVigueur, sansDossier).length === 0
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
const OPTION_QUI_EFFACE = /^--(?:del(?:ete(?:-.*)?)?|remove-source-files)$/
/** `Release` en capitale (Xcode, CMake) et `--release` (Cargo) nomment un mode de construction, pas un envoi. */
const PUBLIER = /[Dd]eploy|[Pp]ublish|(?<![a-z])release(?![a-z])/
/** Ces mots-là, exacts, tels que le shell les donne (`docker push`, `npx vercel`) : ni `a.push(1)`, ni `-m "fix push"`. */
const PUBLIER_EN_CLAIR = new Set(["push", "vercel"])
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

const publie = (entiers: readonly string[], mots: readonly string[]) =>
  entiers.some((mot) => PUBLIER_EN_CLAIR.has(nomDe(nu(mot)))) ||
  mots.some((mot) => mot !== "--release" && !FICHIER_D_ESSAI.test(mot) && PUBLIER.test(mot))

/** Une ligne cachée dans une autre : `eval`, ou un shell, sauf en tête de la commande et lancé sur un fichier de script. */
const cache = (mots: readonly string[], noms: readonly string[]) =>
  noms.includes("eval") ||
  noms.slice(1).some((nom) => SHELL.test(nom)) ||
  (SHELL.test(noms[0] ?? "") && !SCRIPT.test(mots.slice(1).find((mot) => !OPTION_SIMPLE.test(mot)) ?? ""))

/** `/bin/rm`, `RM` (le disque d'un Mac ignore la casse) et `rimraf@5` nomment le même programme. */
const nomDe = (mot: string) => finDuChemin(mot).replace(/(.)@.*$/, "$1")
/** Un argument peut porter une ligne entière (`trap 'rm x' EXIT`) : on le lit mot à mot. */
const decouper = (mot: string) => nu(mot).match(/[^\s;&|()<>`$={},:!]+|[;&|()<>`$={},:!]/g) ?? []

/** Ceux qui lancent le programme qu'on leur nomme. */
const LANCEURS = new Set(["env", "command", "exec", "builtin", "nohup", "nice", "time", "timeout", "sudo", "xargs"])
/** Une option, une variable posée ou un nombre (`-n 5`, `A=1`) : pas encore le programme lancé. */
const AVANT_LE_PROGRAMME = /^-|^\w+=|^\d/
/** Une option dont on sait que le mot suivant n'est pas la valeur : `-0`, `-n1`, `-I{}`, `--a=b`. Toute autre laisse un doute. */
const SANS_VALEUR = /^-(?:[^-]*[\d}rti]|-(?:null|no-run-if-empty|foreground|preserve-status)|.*=.*|-?)$/
/**
 * `env A=1 $OUTIL`, `xargs -I {} $OUTIL {}` : le programme lancé peut être un mot que seul le shell saura nommer. On s'arrête
 * au premier mot qui est à coup sûr un programme ; après une option, il en est peut-être la valeur, et la lecture continue.
 */
function lanceUnInconnu(mots: readonly string[]) {
  if (!LANCEURS.has(nomDe(mots[0] ?? ""))) return false
  const programme = mots.findIndex((mot, n) => {
    const avant = mots[n - 1] ?? ""
    const valeur = avant.startsWith("-") && !SANS_VALEUR.test(avant)
    return !valeur && !AVANT_LE_PROGRAMME.test(mot) && !LANCEURS.has(nomDe(mot))
  })
  return mots.slice(0, programme < 0 ? undefined : programme + 1).some((mot) => /^[$`]/.test(mot))
}

/** `"$TMPDIR/outils/tsc"` : le dossier dépend du shell, le programme est nommé. Sans guillemets, il peut en cacher un autre. */
export const NOM_EN_CLAIR = /^"[^"`()]*\/[\w.@+-]+"$/

/** Ni effacer, ni publier, ni cacher une autre ligne. */
export function ordinaire({ mots }: Commande) {
  const ecrit = mots[0] ?? ""
  const programme = nu(ecrit)
  // Un programme que seul le shell saura nommer.
  if (!programme || (/[$`*?{]/.test(programme) && !NOM_EN_CLAIR.test(ecrit)) || lanceUnInconnu(mots.map(nu))) return false
  if (LECTEURS.has(programme)) return true
  const lus = mots.flatMap(decouper)
  const noms = lus.map(nomDe)
  return !efface(lus, noms) && !publie(mots, lus) && !cache(lus, noms)
}

/** `rm -r "$TMPDIR/essai"` : le bac donne à la commande un dossier temporaire à Kua, et l'agent y range ses propres essais. */
const DU_TEMPORAIRE = /^"\$(?:TMPDIR|\{TMPDIR\})\/\w[\w@+-]*(?:\.[\w@+-]+)*"$/
/** Une ligne qui nomme `TMPDIR` autrement que pour le lire (`$TMPDIR`, `${TMPDIR}`) a pu le changer. */
const TEMPORAIRE_CHANGE = /(?<!\$\{?)TMPDIR|\$\{TMPDIR(?!\})/
/** Celles-ci savent poser une variable sans que son nom se lise. */
const POSENT_UNE_VARIABLE =
  /(?<![\w./-])(?:export|declare|typeset|readonly|local|integer|float|let|read|printf|getopts|mapfile|readarray|unset)\b/
const temporaireSur = ({ texte, commandes }: Ligne) => {
  const lue = sansGuillemets(texte)
  const change = TEMPORAIRE_CHANGE.test(lue) || POSENT_UNE_VARIABLE.test(lue)
  return !change && !commandes.some(({ mots }) => JOUENT_UN_TEXTE.has(nu(mots[0] ?? "")))
}
const menage = ({ mots }: Commande) =>
  mots[0] === "rm" &&
  mots.length > 1 &&
  mots.slice(1).every((mot) => /^-[rfRv]+$/.test(mot) || DU_TEMPORAIRE.test(mot))

/** Un fichier de secrets nommé dans la ligne ; `process.env.X` n'en est pas un, ni un modèle à remplir. */
const SECRETS = /(?<!(?<![\w/-])(?:process|(?:import\.)?meta))\.env(?:rc)?(?![a-z0-9]|\.(?:example|sample|template)(?![\w.-]))/i
export const nommeUnSecret = (ligne: string) => SECRETS.test(nu(ligne))
/**
 * Les variables d'un programme, telles que JavaScript et Python les écrivent : `process.env.X`, `(process.env)`, ou ce que
 * cherche `grep`. `cat process.env` lit un fichier de ce nom.
 */
const VARIABLES = new RegExp(
  [
    /(?<![\w/-])(?:process|import\.meta)\.env(?=\??\.[A-Z_]|\[)/,
    /(?<=[(=]\s*|\.\.\.)process\.env\b(?!\.)/,
    /(?<=\b(?:grep|rg)\s+(?:-\S+\s+)*)process\.env\b/,
    /\bos\.environ\b/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "g",
)
const sansFichierEnv = (ligne: string) => !nu(ligne).replace(VARIABLES, "").toLowerCase().includes(".env")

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
function motifsOrdinaires({ texte, commandes, perdus }: Ligne): string[] {
  if (nommeUnSecret(texte)) return []
  const range = temporaireSur({ texte, commandes, perdus })
  const reservees = commandes.filter((une) => !ordinaire(une) && !(range && menage(une)))
  const reserves = new Set([...perdus, ...reservees.flatMap(({ motifs }) => motifs)])
  return commandes.flatMap(({ motifs }) => motifs).filter((motif) => !reserves.has(motif))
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
 * Ce que le sous-agent de cet appelant suivra : les règles écrites qui demandent ou refusent à l'appelant, et celles que
 * l'appelant suit déjà. Un refus y devient une question : l'appelant n'aurait pas lancé cette commande, son sous-agent la demande.
 */
export function reglesASuivre(appelant: Droits, conversation: Permission.Ruleset): Permission.Rule[] {
  const sansOrigine = !appelant.regles.some((regle) => MARQUE in regle && estDOrigine(regle))
  const motifs = quiDemandent([...appelant.regles, ...conversation, ...appelant.projet.flat()]).map(({ pattern }) => pattern)
  return [...new Set(sansOrigine ? ["*", ...motifs] : motifs)].map((pattern) => ({
    permission: DE_L_APPELANT,
    pattern,
    action: "ask",
  }))
}
