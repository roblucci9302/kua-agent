// kua_change: module de Kua : les règles de projet de `.cursor/rules/` et `.kua/rules/`. Une règle « toujours » entre
// dans les consignes de départ, une règle à motifs se joint à la lecture d'un fichier qui correspond, une règle décrite
// est citée en une ligne. La lecture passe par `lire`, celle des AGENTS.md (secrets, portée du projet) : une règle
// refusée rend une chaîne vide, et ni son corps ni son en-tête ne servent.
import { realpathSync } from "node:fs"
import path from "node:path"
import { Effect } from "effect"
import { Flag } from "@opencode-ai/core/flag/flag"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Glob } from "@opencode-ai/core/util/glob"
import { correspond, lireRegle, type Regle } from "./regles-entete"

const DOSSIERS = [".cursor", ".kua"]
const REGLES_CITEES_AU_PLUS = 100
const DESCRIPTION_AU_PLUS = 200
const LECTURES_A_LA_FOIS = 8
const ANNONCE =
  "Project rules that are not loaded yet. A rule with file patterns is attached automatically when you read a matching " +
  "file; read it yourself before you CREATE a matching file. Read any other rule if its description is relevant to " +
  "your task."

export interface Lieu {
  readonly directory: string
  readonly worktree: string
}

export interface Outils<E> {
  readonly fs: Pick<FSUtil.Interface, "glob">
  readonly lire: (fichier: string) => Effect.Effect<string, E>
}

interface Trouvee extends Regle {
  readonly fichier: string
  /** Le dossier qui porte `.cursor` ou `.kua`. */
  readonly base: string
}

/** De `depart` jusqu'à `racine` comprise ; `depart` seul s'il n'est pas dedans. */
function jusqua(depart: string, racine: string) {
  const suite = [depart]
  let courant = depart
  while (courant !== racine && FSUtil.contains(racine, courant)) {
    courant = path.dirname(courant)
    suite.push(courant)
  }
  return suite
}

/** Hors de git, le dossier de travail vaut la racine du disque : on ne remonte pas. */
const ouverts = (lieu: Lieu) => jusqua(lieu.directory, lieu.worktree === "/" ? lieu.directory : lieu.worktree)

function reel(chemin: string) {
  try {
    return realpathSync.native(chemin)
  } catch {
    // Fichier pas encore là : le chemin tel qu'il est écrit se compare.
    return chemin
  }
}

/** Le chemin de `cible` depuis `base`, séparé par `/` ; rien si elle est dehors. */
function relatif(base: string, cible: string) {
  const [de, vers] = FSUtil.contains(base, cible) ? [base, cible] : [reel(base), reel(cible)]
  if (!FSUtil.contains(de, vers)) return undefined
  return path.relative(de, vers).split(path.sep).join("/")
}

/** Un dossier absent ou illisible ne donne rien ; les liens vers des dossiers ne sont pas suivis. */
const lister = <E>(base: string, outils: Outils<E>) =>
  Effect.forEach(DOSSIERS, (dossier) =>
    outils.fs
      .glob("**/*.{md,mdc}", { cwd: path.join(base, dossier, "rules"), absolute: true, include: "file", dot: true })
      .pipe(Effect.catch(() => Effect.succeed<string[]>([]))),
  ).pipe(Effect.map((listes) => listes.flat().sort()))

/** `deja` : les fichiers que les réglages nomment déjà, qui ne se joignent pas deux fois. */
const charger = <E>(bases: readonly string[], deja: ReadonlySet<string>, outils: Outils<E>) =>
  Effect.gen(function* () {
    const listes = yield* Effect.forEach(bases, (base) =>
      lister(base, outils).pipe(Effect.map((fichiers) => fichiers.map((fichier) => ({ base, fichier })))),
    )
    const lues = yield* Effect.forEach(
      listes.flat().filter((une) => !deja.has(path.resolve(une.fichier))),
      (une) => outils.lire(une.fichier).pipe(Effect.map((texte) => ({ ...une, texte }))),
      { concurrency: LECTURES_A_LA_FOIS },
    )
    return lues.flatMap(({ base, fichier, texte }): Trouvee[] =>
      texte ? [{ base, fichier: path.resolve(fichier), ...lireRegle(texte) }] : [],
    )
  })

const jointe = (regle: Trouvee) => ({
  filepath: regle.fichier,
  content: `Instructions from: ${regle.fichier}\n${regle.corps}`,
})

function ligne(regle: Trouvee) {
  const motifs = regle.motifs.length > 0 ? ` (files: ${regle.motifs.join(", ")})` : ""
  const description = regle.description ? `: ${regle.description.slice(0, DESCRIPTION_AU_PLUS)}` : ""
  return `- ${regle.fichier}${motifs}${description}`
}

function annonce(regles: readonly Trouvee[]) {
  if (regles.length === 0) return []
  const citees = regles.slice(0, REGLES_CITEES_AU_PLUS).map(ligne)
  const reste = regles.length - citees.length
  return [[ANNONCE, ...citees, ...(reste > 0 ? [`and ${reste} more`] : [])].join("\n")]
}

/** Les consignes de départ : les règles « toujours » en entier, puis une ligne par règle à motifs ou décrite. */
export const consignes = <E>(lieu: Lieu, deja: ReadonlySet<string>, outils: Outils<E>) =>
  Effect.gen(function* () {
    if (Flag.KILO_DISABLE_PROJECT_CONFIG) return []
    const regles = yield* charger(ouverts(lieu), deja, outils)
    const toujours = regles.filter((une) => une.sorte === "toujours" && une.corps).map((une) => jointe(une).content)
    return [...toujours, ...annonce(regles.filter((une) => une.sorte === "motifs" || une.sorte === "decrite"))]
  })

/**
 * Les règles à joindre à la lecture de `cible` : celles à motifs qui correspondent, et les règles « toujours » des
 * sous-dossiers qui la contiennent (celles du dossier ouvert et au-dessus sont déjà dans les consignes).
 */
export const aLaLecture = <E>(lieu: Lieu, cible: string, deja: ReadonlySet<string>, outils: Outils<E>) =>
  Effect.gen(function* () {
    if (Flag.KILO_DISABLE_PROJECT_CONFIG) return []
    const dessous = FSUtil.contains(lieu.directory, cible)
      ? jusqua(path.dirname(cible), lieu.directory).filter((dossier) => dossier !== lieu.directory)
      : []
    const regles = yield* charger([...dessous, ...ouverts(lieu)], deja, outils)
    const vaut = (regle: Trouvee) => {
      if (regle.fichier === cible || !regle.corps) return false
      if (regle.sorte === "toujours") return dessous.includes(regle.base)
      const chemin = regle.sorte === "motifs" ? relatif(regle.base, cible) : undefined
      return chemin !== undefined && correspond(regle.motifs, chemin, Glob.match)
    }
    return regles.filter(vaut).map(jointe)
  })
