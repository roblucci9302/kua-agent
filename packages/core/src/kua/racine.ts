// kua_change: module de Kua (M12b-1) : la racine d'un projet est le dossier qui porte son `.git`, lue sur le disque.
// Jamais la réponse de git : elle suit les réglages du projet, et un projet reçu avec son `.git` y nommerait un autre
// dossier comme le sien.
//
// Deux lecteurs d'un même `.git` finissent par diverger. Kua n'accepte donc que les formes que git écrit lui-même ; toute
// autre, et toute erreur de lecture, n'est un dépôt ni pour Kua, ni pour git, lancé alors de façon à n'en trouver aucun.
// Dès que le dépôt n'est pas un `.git` ordinaire, git ne cherche plus : son dossier et son dossier de travail lui sont
// donnés ensemble (`environnementGit`). Lu par le moteur et par l'extension, sans dépendance.
import { accessSync, constants, lstatSync, readFileSync, readlinkSync, realpathSync, statSync, type Stats } from "node:fs"
import os from "node:os"
import path from "node:path"

type Variables = Record<string, string | undefined>

const GIT = ".git"
const TETE = "HEAD"
const COMMUN = "commondir"
const COPIES = "worktrees"
/** Les fichiers où git lit le dossier de travail d'un dépôt ; il n'y suit pas les fichiers inclus. */
const REGLAGES = ["config", "config.worktree"]
/** Plus large que git, à dessein : au moindre doute, le dossier de travail est imposé. */
const DOSSIER_DE_TRAVAIL = /worktree/i
/** Un dépôt sans dossier de travail (`git clone --bare`). */
const NU = /^\s*bare\s*(=\s*(true|yes|on|1)\s*)?$/im
/** Ce que git exige d'un `HEAD` : une branche, ou l'empreinte d'un commit. */
const TETE_DE_GIT = /^(ref:[ \t]*refs\/|[0-9a-f]{40})/i
/** Un fichier de git qui ne porte qu'un chemin, ou un `HEAD`. */
const TAILLE_MAX = 8192
const ABSENT = ["ENOENT", "ENOTDIR"]
/** Variables de git qui désigneraient un autre dépôt que celui du dossier ouvert : jamais héritées. */
const HERITEES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_NAMESPACE",
  "GIT_PREFIX",
]
/** Options de git suivies de leur valeur, avant le nom de la commande. */
const AVEC_VALEUR = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
  "--attr-source",
])
/** Un dépôt qui n'existe pas : git échoue au lieu de travailler ailleurs. */
const AUCUN_DEPOT = { GIT_DIR: os.devNull }

/** Le dépôt d'un dossier. Tous les chemins sont réels. */
export interface Depot {
  /** Le dossier qui porte le `.git`. */
  readonly racine: string
  readonly git: string
  /** Le dépôt d'une copie de travail liée ; `git` est alors la fiche de cette copie. */
  readonly commun?: string | undefined
  /** Sans dossier de travail. */
  readonly nu: boolean
  /** Un `.git` ordinaire : git, lancé seul, y arrive et reste dans `racine`. */
  readonly ordinaire: boolean
}

/** `refus` : il y a là quelque chose que git pourrait prendre pour un dépôt, et que Kua ne lit pas sans ambiguïté. */
export type Lecture =
  | { readonly etat: "depot"; readonly depot: Depot }
  | { readonly etat: "aucun" }
  | { readonly etat: "refus" }

export function reel(chemin: string) {
  try {
    return realpathSync.native(chemin)
  } catch {
    return path.resolve(chemin)
  }
}

const absent = (cause: unknown) =>
  cause instanceof Error && "code" in cause && typeof cause.code === "string" && ABSENT.includes(cause.code)

/** L'entrée elle-même, sans suivre un lien ; `undefined` si elle manque. Toute autre erreur est levée. */
function entree(chemin: string): Stats | undefined {
  try {
    return lstatSync(chemin)
  } catch (cause) {
    if (absent(cause)) return undefined
    throw cause
  }
}

function exiger(vrai: boolean, quoi: string): asserts vrai {
  if (!vrai) throw new Error(`Not a repository layout that git writes: ${quoi}`)
}

/** Un petit fichier ordinaire, en UTF-8 : un chemin mal décodé en nommerait un autre. */
function lire(fichier: string) {
  const vu = lstatSync(fichier)
  exiger(vu.isFile() && vu.size <= TAILLE_MAX, fichier)
  const octets = readFileSync(fichier)
  const texte = octets.toString("utf8")
  exiger(Buffer.from(texte, "utf8").equals(octets), fichier)
  return texte
}

/** Le chemin écrit dans ce fichier, qui ne contient que cette ligne. */
function lireChemin(fichier: string, avant = "") {
  const ligne = /^([^\0\r\n]+)\r?\n?$/.exec(lire(fichier))?.[1]
  exiger(ligne !== undefined && ligne.startsWith(avant) && ligne.length > avant.length, fichier)
  return ligne.slice(avant.length)
}

/** Là où ce chemin mène. Suivi pas à pas, comme le système, et lu comme un texte, il doit mener au même endroit. */
function suivre(depuis: string, chemin: string) {
  const { root } = path.parse(chemin)
  const segments = chemin.slice(root.length).split(path.sep === "/" ? "/" : /[\\/]/)
  const arrivee = segments
    .filter((segment) => segment !== "" && segment !== ".")
    .reduce(
      (ici, segment) => (segment === ".." ? path.dirname(ici) : realpathSync.native(path.join(ici, segment))),
      root === "" ? depuis : root,
    )
  exiger(realpathSync.native(path.resolve(depuis, chemin)) === realpathSync.native(arrivee), chemin)
  return realpathSync.native(arrivee)
}

const exigerTete = (dossier: string) => exiger(TETE_DE_GIT.test(lire(path.join(dossier, TETE))), dossier)

/** Sans eux, git ne reconnaît pas le dépôt, et en cherche un autre plus haut. */
function exigerObjets(depot: string) {
  for (const nom of ["objects", "refs"]) {
    const dossier = path.join(depot, nom)
    exiger(statSync(dossier).isDirectory(), dossier)
    accessSync(dossier, constants.X_OK)
  }
}

const reglages = (dossier: string) =>
  REGLAGES.map((nom) => path.join(dossier, nom))
    .filter((fichier) => entree(fichier) !== undefined)
    .map((fichier) => {
      exiger(statSync(fichier).isFile(), fichier)
      return readFileSync(fichier, "utf8")
    })
    .join("\n")

/** Le dépôt dont `git` est la fiche d'une copie ; la fiche et la copie se désignent l'une l'autre. */
function lireCommun(git: string, racine: string) {
  const commun = suivre(git, lireChemin(path.join(git, COMMUN)))
  exiger(path.dirname(git) === path.join(commun, COPIES), git)
  exiger(entree(path.join(commun, COMMUN)) === undefined, commun)
  exiger(suivre(git, lireChemin(path.join(git, "gitdir"))) === realpathSync.native(path.join(racine, GIT)), git)
  // Rangée dans le projet, la fiche est écrite par lui, et ferait de n'importe quel dossier son dépôt.
  const relatif = path.relative(racine, git)
  exiger(relatif.split(path.sep)[0] === ".." || path.isAbsolute(relatif), git)
  exigerTete(commun)
  return commun
}

/** Git ne juge plus à qui est un dépôt qu'on lui impose : Kua le fait, sans les exceptions de `safe.directory`. */
function exigerSien(chemins: readonly string[]) {
  const moi = process.geteuid?.()
  if (moi) for (const chemin of chemins) exiger(lstatSync(chemin).uid === moi, chemin)
}

function lireGit(racine: string, nuDessous: boolean): Depot {
  const point = path.join(racine, GIT)
  const vu = lstatSync(point)
  const dossier = vu.isDirectory() || (vu.isSymbolicLink() && statSync(point).isDirectory())
  const git = dossier ? realpathSync.native(point) : suivre(racine, lireChemin(point, "gitdir: "))
  exigerTete(git)
  const lie = entree(path.join(git, COMMUN)) !== undefined
  exiger(!(lie && dossier), git)
  const commun = lie ? lireCommun(git, racine) : undefined
  exigerObjets(commun ?? git)
  const texte = [git, commun].map((ou) => (ou ? reglages(ou) : "")).join("\n")
  const deplace = DOSSIER_DE_TRAVAIL.test(texte)
  const ordinaire = vu.isDirectory() && !nuDessous && !deplace
  if (!ordinaire) exigerSien([point, racine, git])
  return { racine, git, commun, nu: !commun && !deplace && NU.test(texte), ordinaire }
}

const parents = (depuis: string): string[] => {
  const dessus = path.dirname(depuis)
  return dessus === depuis ? [depuis] : [depuis, ...parents(dessus)]
}

/** Un dossier pas encore créé est jugé là où il le sera. */
function existant(ici: string) {
  const present = parents(path.resolve(ici)).find((dossier) => entree(dossier) !== undefined)
  return realpathSync.native(present ?? ici)
}

/** Le dépôt de ce dossier : celui du `.git` le plus proche, en remontant. */
export function lireDepot(ici: string): Lecture {
  try {
    const dossiers = parents(existant(ici))
    const rang = dossiers.findIndex((dossier) => entree(path.join(dossier, GIT)) !== undefined)
    const racine = dossiers[rang]
    // Git prend aussi pour un dépôt un dossier rangé comme un `.git`, sans ce nom. Kua, non.
    const nu = (racine ? dossiers.slice(0, rang) : dossiers).some((dossier) => entree(path.join(dossier, TETE)) !== undefined)
    if (racine !== undefined) return { etat: "depot", depot: lireGit(racine, nu) }
    return { etat: nu ? "refus" : "aucun" }
  } catch {
    return { etat: "refus" }
  }
}

function existe(chemin: string) {
  try {
    return entree(chemin) !== undefined
  } catch {
    return true
  }
}

/** La racine du dépôt de ce dossier ; `undefined` hors d'un dépôt que Kua accepte. */
export function racineGit(ici: string) {
  const lecture = lireDepot(ici)
  return lecture.etat === "depot" ? lecture.depot.racine : undefined
}

/** Ce chemin est-il ce dossier, ou dedans ? Les deux sont réels. */
export const contient = (dossier: string, chemin: string) => {
  const relatif = path.relative(dossier, chemin)
  return relatif !== ".." && !relatif.startsWith(`..${path.sep}`) && !path.isAbsolute(relatif)
}

/** Tous les dépôts autour de ce chemin, du plus proche au plus lointain ; un refus arrête la lecture. */
function depotsAutour(ici: string): Exclude<Lecture, { etat: "aucun" }>[] {
  const lecture = lireDepot(ici)
  if (lecture.etat === "aucun") return []
  if (lecture.etat === "refus") return [lecture]
  const { racine } = lecture.depot
  const dessus = path.dirname(racine)
  return dessus === racine ? [lecture] : [lecture, ...depotsAutour(dessus)]
}

/** Aucun chemin honnête n'en suit autant ; macOS s'arrête lui aussi à 32. */
const LIENS_MAX = 32

const segments = (chemin: string) =>
  chemin.split(path.sep === "/" ? "/" : /[\\/]/).filter((segment) => segment !== "" && segment !== ".")

/**
 * Tous les liens suivis pour atteindre ce chemin à partir de `depuis`, dossiers compris, chacun à sa vraie place, puis
 * l'arrivée. `undefined` : une boucle, trop de liens, ou une étape qui ne se lit pas.
 */
export function parcours(chemin: string, depuis = path.parse(chemin).root): { liens: string[]; arrivee: string } | undefined {
  const liens: string[] = []
  const reste = segments(path.relative(depuis, chemin))
  try {
    let ici = realpathSync.native(depuis)
    for (let segment = reste.shift(); segment !== undefined; segment = reste.shift()) {
      if (segment === "..") {
        ici = path.dirname(ici)
        continue
      }
      const vise = path.join(ici, segment)
      const vu = entree(vise)
      if (vu === undefined) return { liens, arrivee: path.join(realpathSync.native(ici), segment, ...reste) }
      if (!vu.isSymbolicLink()) {
        ici = vise
        continue
      }
      liens.push(path.join(realpathSync.native(ici), segment))
      if (liens.length > LIENS_MAX) return undefined
      const cible = readlinkSync(vise)
      const { root } = path.parse(cible)
      if (root !== "") ici = root
      reste.unshift(...segments(cible.slice(root.length)))
    }
    return { liens, arrivee: realpathSync.native(ici) }
  } catch {
    return undefined
  }
}

/** Un même dossier git, ou l'un rangé dans l'autre : un sous-module, et le projet qui le contient. */
function apparentes(un: Depot, autre: Depot) {
  const [a, b] = [un.commun ?? un.git, autre.commun ?? autre.git]
  return contient(a, b) || contient(b, a)
}

/**
 * `dossiers` : le dossier ouvert, et la racine de son dépôt. `situer` : pour un fichier ou un lien, à sa vraie place, le
 * dossier du projet où il est rangé, ou `undefined` s'il est ailleurs. Une autre copie du même dépôt est encore le projet,
 * où qu'elle soit. La question part du fichier : aucune liste de copies à tenir. Dans le doute (l'un des dépôts ne se lit
 * pas), c'est le projet : ce que le projet écrit dans un `.git` peut donc retirer la confiance, pas la donner. Tous les
 * dépôts autour du fichier comptent, sinon un dépôt rangé dans le projet la rendrait.
 */
export function dossierDuProjet(ouvert: string) {
  const lecture = lireDepot(ouvert)
  const projet = lecture.etat === "depot" ? lecture.depot : undefined
  const dossiers = [reel(ouvert), ...(projet ? [projet.racine] : [])]
  const situer = (vrai: string) => {
    const dedans = dossiers.find((dossier) => contient(dossier, vrai))
    if (dedans !== undefined) return dedans
    if (lecture.etat === "refus") return path.dirname(vrai)
    // Depuis le dossier qui le porte : lire à partir d'un lien le suivrait, et trouverait les dépôts de sa cible.
    for (const autour of depotsAutour(path.dirname(vrai))) {
      if (autour.etat === "refus") return path.dirname(vrai)
      if (projet && apparentes(projet, autour.depot)) return autour.depot.racine
    }
    return undefined
  }
  return { dossiers, situer }
}

/** Ce qui tient git, lancé dans `ici`, au dépôt que Kua y a lu. Vide pour un `.git` ordinaire, et loin de tout dépôt. */
export function detourGit(ici: string): Record<string, string> {
  const lecture = lireDepot(ici)
  if (lecture.etat === "aucun") return {}
  if (lecture.etat === "refus") return AUCUN_DEPOT
  const { racine, git, nu, ordinaire } = lecture.depot
  if (ordinaire) return {}
  return nu ? { GIT_DIR: git } : { GIT_DIR: git, GIT_WORK_TREE: racine }
}

/** La commande de cette ligne git, le dossier où elle travaille, et si l'appelant nomme lui-même le dépôt. */
function lireLigne(args: readonly string[], ici: string): { commande?: string; ici: string; nomme: boolean } {
  const [premier, second = "", ...reste] = args
  if (premier === undefined || !premier.startsWith("-")) return { commande: premier, ici, nomme: false }
  const nomme = premier === "--git-dir" || premier.startsWith("--git-dir=")
  const suite = AVEC_VALEUR.has(premier)
    ? lireLigne(reste, premier === "-C" ? path.resolve(ici, second) : ici)
    : lireLigne(args.slice(1), ici)
  return { ...suite, nomme: nomme || suite.nomme }
}

export const estGit = (programme: string) => /^git(\.exe)?$/i.test(path.basename(programme))

/**
 * Les variables d'une commande git lancée dans `ici` : elle travaille dans le dépôt que Kua y a lu, quoi qu'en disent ses
 * réglages et les variables héritées. Un dépôt que l'appelant nomme lui-même, par une option ou dans `env`, reste le sien.
 */
export function environnementGit(args: readonly string[], ici: string, env: Variables = process.env): Variables {
  const propre = { ...env }
  for (const nom of HERITEES) if (propre[nom] === process.env[nom]) delete propre[nom]
  const ligne = lireLigne(args, ici)
  if (ligne.nomme || propre.GIT_DIR !== undefined || ligne.commande === "clone") return propre
  // `init` ne cherche pas de dépôt ; il s'installe pourtant dans celui que nomme un `.git` déjà là.
  if (ligne.commande === "init")
    return existe(path.join(ligne.ici, GIT)) && lireDepot(ligne.ici).etat === "refus" ? { ...propre, ...AUCUN_DEPOT } : propre
  return { ...propre, ...detourGit(ligne.ici) }
}

/** Les variables que `simple-git` refuse de recevoir sans en être averti, et retire quand elles sont héritées. */
const GARDEES = /^(git_.*|editor|visual|pager|prefix|ssh_askpass)$/i

/**
 * Les mêmes, pour `simple-git`, dont `.env()` remplace toutes les variables ; `undefined` s'il n'y a rien à changer.
 * `env` : celles que l'appelant a choisies.
 */
export function variablesSimpleGit(ici: string, env?: Variables) {
  const detour = detourGit(ici)
  if (!env && Object.keys(detour).length === 0) return undefined
  const base = env ?? Object.fromEntries(Object.entries(process.env).filter(([nom]) => !GARDEES.test(nom)))
  return { env: { ...base, ...detour }, permises: Object.keys(detour) }
}
