// kua_change: module de Kua (M12b-1) : la racine d'un projet est le dossier qui porte son `.git`, dossier ou fichier,
// trouvé en remontant depuis le dossier ouvert. Jamais la réponse de git : elle suit les réglages du projet, et un projet
// reçu avec son `.git` y nommerait un autre dossier comme le sien.
//
// Lu par le moteur et par l'extension, sans dépendance : `racineGit` dit la racine, `environnementGit` fait travailler
// git dans cette même racine. Un sous-module, dont git règle lui-même le dossier de travail, y est déjà chez lui.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"

type Variables = Record<string, string | undefined>

const GIT = ".git"
const COPIES = "worktrees"
/** Les fichiers où git lit le dossier de travail d'un dépôt ; il n'y suit pas les fichiers inclus. */
const REGLAGES = ["config", "config.worktree"]
const DOSSIER_DE_TRAVAIL = /worktree[ \t]*=/i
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
/** Ces commandes créent un dépôt : elles n'en cherchent pas. */
const CREENT = new Set(["init", "clone"])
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

export function reel(chemin: string) {
  try {
    return realpathSync.native(chemin)
  } catch {
    return path.resolve(chemin)
  }
}

/** Un fichier ordinaire ; `undefined` s'il manque. */
function lire(chemin: string) {
  try {
    return statSync(chemin).isFile() ? readFileSync(chemin, "utf8") : undefined
  } catch {
    return undefined
  }
}

const parents = (depuis: string): string[] => {
  const dessus = path.dirname(depuis)
  return dessus === depuis ? [depuis] : [depuis, ...parents(dessus)]
}

const porte = (dossier: string) => existsSync(path.join(dossier, GIT))

/** Le dossier le plus proche, en remontant, qui porte un `.git`. */
export const racineGit = (depuis: string) => parents(path.resolve(depuis)).find(porte)

export interface DossierGit {
  readonly git: string
  /** Le dépôt d'une copie de travail liée. */
  readonly commun?: string
  /** Une copie de travail que git n'a pas faite : sa fiche n'est pas rangée dans ce dépôt, ou l'est dans le projet. */
  readonly inventee: boolean
}

function decrire(git: string, racine?: string): DossierGit {
  const renvoi = lire(path.join(git, "commondir"))?.replace(/[\r\n]+$/, "")
  if (!renvoi) return { git, inventee: false }
  const commun = reel(path.resolve(git, renvoi))
  const relatif = racine === undefined ? ".." : path.relative(reel(racine), git)
  const dansLeProjet = relatif.split(path.sep)[0] !== ".." && !path.isAbsolute(relatif)
  return { git, commun, inventee: dansLeProjet || path.dirname(git) !== path.join(commun, COPIES) }
}

/** Le dossier git de `racine`, qui porte un `.git`. */
export function dossierGit(racine: string): DossierGit {
  const point = path.join(racine, GIT)
  const renvoi = lire(point)?.match(/^gitdir: ([\s\S]+?)[\r\n]*$/)?.[1]
  return decrire(reel(renvoi === undefined ? point : path.resolve(racine, renvoi)), racine)
}

/** Ce dossier git nomme lui-même un dossier de travail, ou n'est pas ce qu'il dit. */
const suspect = ({ git, commun, inventee }: DossierGit) =>
  inventee ||
  [git, commun]
    .filter((dossier) => dossier !== undefined)
    .some((dossier) => REGLAGES.some((nom) => DOSSIER_DE_TRAVAIL.test(lire(path.join(dossier, nom)) ?? "")))

/** Ce qui retient git, lancé dans `ici`, à la racine du projet. Vide presque toujours : git y va de lui-même. */
export function detourGit(ici: string): Record<string, string> {
  const dossiers = parents(path.resolve(ici))
  // Git remonte au-delà d'un `.git` abîmé, et prend aussi un dossier rangé comme un dépôt « nu » : tous sont regardés.
  const douteux = dossiers.some(
    (dossier) =>
      (porte(dossier) && suspect(dossierGit(dossier))) ||
      (existsSync(path.join(dossier, "HEAD")) && suspect(decrire(reel(dossier)))),
  )
  if (!douteux) return {}
  const racine = dossiers.find(porte)
  if (racine === undefined || dossierGit(racine).inventee) return AUCUN_DEPOT
  const plafonds = [path.dirname(racine), process.env.GIT_CEILING_DIRECTORIES].filter(Boolean)
  return { GIT_WORK_TREE: racine, GIT_CEILING_DIRECTORIES: plafonds.join(path.delimiter) }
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
 * Les variables d'une commande git lancée dans `ici` : elle travaille dans la racine du projet, quoi qu'en disent ses
 * réglages et les variables héritées. Un dépôt que l'appelant nomme lui-même, par une option ou dans `env`, reste le sien.
 */
export function environnementGit(args: readonly string[], ici: string, env: Variables = process.env): Variables {
  const propre = { ...env }
  for (const nom of HERITEES) if (propre[nom] === process.env[nom]) delete propre[nom]
  const ligne = lireLigne(args, ici)
  if (ligne.nomme || propre.GIT_DIR !== undefined || CREENT.has(ligne.commande ?? "")) return propre
  return { ...propre, ...detourGit(ligne.ici) }
}
