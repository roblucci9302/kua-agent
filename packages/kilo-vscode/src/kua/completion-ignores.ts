// kua_change: module de Kua (« la complétion pendant la frappe ») : un fichier que le projet demande d'ignorer ne part pas.
//
// `.gitignore` (celui de la racine et ceux des sous-dossiers) et `.kilocodeignore` (la racine) se jugent chacun de son côté, et
// un seul refus suffit : réunis, un `!motif` de l'un rouvrirait ce que l'autre ferme. Le contrôle de Kilo
// (`FileIgnoreController`), que d'autres fonctions partagent, ne lit que l'un des deux, une fois ; il reste tel quel, et s'ajoute.
import { readFile, stat } from "node:fs/promises"
import * as path from "node:path"
import ignore, { type Ignore } from "ignore"

const GITIGNORE = ".gitignore"
const KILOCODEIGNORE = ".kilocodeignore"
const ABSENT = ["ENOENT", "ENOTDIR"]

const absent = (cause: unknown) =>
  cause instanceof Error && "code" in cause && typeof cause.code === "string" && ABSENT.includes(cause.code)

/**
 * La même liste, lue en tenant compte des majuscules, puis sans : Git suit le disque, que rien ici ne dit. Un fichier que
 * l'une des deux lectures écarte est écarté.
 */
type Liste = readonly Ignore[]
const LECTURES = [{ ignorecase: false }, { ignorecase: true }]

/** Sans la marque qu'un éditeur met en tête, qui fausserait le premier motif ; macOS écrit les accents en deux signes. */
const lire = (texte: string): Liste =>
  LECTURES.map((options) => ignore(options).add(texte.replace(/^\uFEFF/, "").normalize("NFC")))

const lues = new Map<string, { readonly empreinte: string; readonly liste: Liste }>()

/** Relue quand sa date ou sa taille change ; `undefined` : il n'y en a pas. Lève si elle ne se lit pas. */
async function listeDe(fichier: string): Promise<Liste | undefined> {
  try {
    const { mtimeMs, ctimeMs, size } = await stat(fichier)
    const empreinte = [mtimeMs, ctimeMs, size].join()
    const connue = lues.get(fichier)
    if (connue?.empreinte === empreinte) return connue.liste
    const liste = lire(await readFile(fichier, "utf8"))
    lues.set(fichier, { empreinte, liste })
    return liste
  } catch (cause) {
    lues.delete(fichier)
    if (absent(cause)) return undefined
    throw cause
  }
}

/** Une liste, et le nombre de dossiers entre la racine et elle. */
type Rangee = { readonly rang: number; readonly liste: Liste }

/**
 * Comme Git : chaque dossier du chemin, du plus haut au fichier. Pour chacun, la liste la plus proche qui en parle décide, et un
 * dossier ignoré ferme tout ce qu'il contient.
 */
function ecarte(noms: readonly string[], listes: readonly Rangee[], lecture: number) {
  return noms.some((_, rang) => {
    const suite = rang < noms.length - 1 ? "/" : ""
    for (const { rang: depuis, liste } of listes) {
      if (depuis > rang) continue
      const dit = liste[lecture]?.test(noms.slice(depuis, rang + 1).join("/") + suite)
      if (dit?.ignored) return true
      if (dit?.unignored) return false
    }
    return false
  })
}

/** Le projet écarte-t-il ce fichier ? `relatif` : son chemin sous `racine`, avec des « / ». Une liste illisible écarte tout. */
export async function estIgnore(racine: string, relatif: string): Promise<boolean> {
  const ecrits = relatif.split("/")
  const noms = ecrits.map((nom) => nom.normalize("NFC"))
  try {
    const dossiers = noms.map((_, rang) => path.join(racine, ...ecrits.slice(0, rang)))
    const [deKilo, ...deGit] = await Promise.all([
      listeDe(path.join(racine, KILOCODEIGNORE)),
      ...dossiers.map((dossier) => listeDe(path.join(dossier, GITIGNORE))),
    ])
    const rangees = (listes: readonly (Liste | undefined)[]) =>
      listes.flatMap((liste, rang) => (liste ? [{ rang, liste }] : [])).reverse()
    return [rangees([deKilo]), rangees(deGit)].some((listes) =>
      LECTURES.some((_, lecture) => ecarte(noms, listes, lecture)),
    )
  } catch (cause) {
    console.warn("[Kua] complétion : liste de fichiers à ignorer illisible", String(codeDe(cause)))
    return true
  }
}

/** Le code du système seulement : le message porterait un chemin de l'utilisateur. */
const codeDe = (cause: unknown) => (cause instanceof Error && "code" in cause ? cause.code : "inconnu")
