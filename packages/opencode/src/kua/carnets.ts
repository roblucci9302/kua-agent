// kua_change: module de Kua (carnets Jupyter). Deux questions : quand les outils des carnets sont offerts (`offrir`), et quel
// fichier une demande vise vraiment (`situer`). L'éditeur écrit hors du bac : ce qui n'a pas à être touché est refusé ici, avant
// toute carte, et la cible jugée part avec la demande pour être comparée à l'écriture. Les règles : `carnets-regles.ts`.
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs"
import { readdir } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Effect, type Schema } from "effect"
import ignore from "ignore"
import { contient, reel } from "@opencode-ai/core/kua/racine"
import * as Log from "@opencode-ai/core/util/log"
import type { SessionV1 } from "@opencode-ai/core/v1/session"
import { InstanceState } from "@/effect/instance-state"
import type { EditResult } from "@/kilocode/notebook/protocol"

const log = Log.create({ service: "kua-carnets" })
const EXTENSION = ".ipynb"
const estUnCarnet = (chemin: string) => path.extname(chemin).toLowerCase() === EXTENSION

// --- Le fichier visé --------------------------------------------------------------------------------------------------

export type Lieu = {
  /** Le chemin demandé, absolu. */
  demande: string
  /** Le vrai fichier, liens suivis : celui qui est jugé, puis comparé par l'éditeur avant d'écrire. */
  cible: string
  /** Pour les règles : le chemin demandé, et le vrai s'il diffère, depuis la racine du dépôt. */
  motifs: string[]
}

const absent = (cause: unknown) =>
  cause instanceof Error && "code" in cause && (cause.code === "ENOENT" || cause.code === "ENOTDIR")

/** Ce que rend cette lecture du disque ; `undefined` si rien n'est là. Toute autre erreur est levée. */
function siPresent<T>(lire: () => T): T | undefined {
  try {
    return lire()
  } catch (cause) {
    if (absent(cause)) return undefined
    throw cause
  }
}

/** Le vrai chemin d'un carnet à créer : son dossier existe, et rien n'est à sa place, pas même un lien cassé. */
function placeLibre(demande: string, chemin: string) {
  if (siPresent(() => lstatSync(demande))) throw new Error(`Notebook already exists: ${chemin}`)
  const dossier = siPresent(() => realpathSync.native(path.dirname(demande)))
  if (dossier === undefined) throw new Error(`The folder of this notebook does not exist: ${chemin}`)
  return path.join(dossier, path.basename(demande))
}

function enPlace(demande: string, chemin: string) {
  const cible = siPresent(() => realpathSync.native(demande))
  if (cible === undefined) throw new Error(`This notebook does not exist: ${chemin}`)
  if (!estUnCarnet(cible) || !statSync(cible).isFile()) throw new Error(`This file is not a notebook: ${chemin}`)
  return cible
}

/** Situe le carnet demandé, ou lève une erreur qui dit à l'agent pourquoi il est refusé. */
export function situer(projet: { directory: string; worktree: string }, chemin: string, creer: boolean): Lieu {
  const demande = path.isAbsolute(chemin) ? path.normalize(chemin) : path.join(projet.directory, chemin)
  const dossier = reel(projet.directory)
  const racine = reel(projet.worktree)
  const dehors = () => new Error(`This notebook is outside the project: ${chemin}`)
  if (!contient(projet.directory, demande) && !contient(dossier, demande)) throw dehors()
  if (!estUnCarnet(demande)) throw new Error(`This file is not a notebook: ${chemin}`)
  const cible = creer ? placeLibre(demande, chemin) : enPlace(demande, chemin)
  if (!contient(dossier, cible)) throw dehors()

  const parSonNom = contient(projet.directory, demande)
  const nomme = parSonNom ? path.join(dossier, path.relative(projet.directory, demande)) : demande
  if ([...new Set([nomme, cible])].some((un) => estIgnore(dossier, racine, un)))
    throw new Error(`This notebook is ignored by the project (.gitignore or .kilocodeignore): ${chemin}`)
  return {
    demande,
    cible,
    motifs: [
      ...new Set([path.relative(parSonNom ? projet.worktree : racine, demande), path.relative(racine, cible)]),
    ],
  }
}

type Regles = { dossier: string; filtre: ReturnType<typeof ignore> }

function lireRegles(dossier: string, nom: string): Regles | undefined {
  try {
    const texte = siPresent(() => readFileSync(path.join(dossier, nom), "utf8"))
    return texte?.trim() ? { dossier, filtre: ignore().add(texte) } : undefined
  } catch (cause) {
    throw new Error(`Kua could not check whether this notebook is ignored: ${nom} cannot be read`, { cause })
  }
}

/** Les dossiers de `haut` jusqu'à celui de ce fichier, du plus haut au plus profond. */
function dossiersJusqua(haut: string, fichier: string) {
  const morceaux = path.relative(haut, path.dirname(fichier)).split(path.sep).filter(Boolean)
  return morceaux.reduce((vus, morceau) => [...vus, path.join(vus.at(-1) ?? haut, morceau)], [haut])
}

/**
 * Comme l'éditeur : `.kilocodeignore` à la racine du projet remplace tout, sinon les `.gitignore` du dépôt, le plus profond
 * l'emportant. Un dossier ignoré l'est avec tout ce qu'il contient.
 */
function estIgnore(projet: string, racine: string, fichier: string) {
  const propres = lireRegles(projet, ".kilocodeignore")
  // Sans dépôt, la « racine » est celle du disque : ses règles ne sont pas celles du projet.
  const haut = propres || racine === path.parse(racine).root || !contient(racine, projet) ? projet : racine
  const dossiers = dossiersJusqua(haut, fichier)
  const regles = propres ? [propres] : dossiers.flatMap((dossier) => lireRegles(dossier, ".gitignore") ?? [])
  const refuse = (chemin: string, suffixe: "" | "/") => {
    for (const { dossier, filtre } of regles.toReversed()) {
      const relatif = path.relative(dossier, chemin)
      if (relatif === "" || !contient(dossier, chemin)) continue
      const avis = filtre.test(relatif.split(path.sep).join("/") + suffixe)
      if (avis.ignored) return true
      if (avis.unignored) return false
    }
    return false
  }
  return dossiers.slice(1).some((dossier) => refuse(dossier, "/")) || refuse(fichier, "")
}

/** Dit à l'agent, quand la cellule qu'il a remplacée garde ses sorties. */
export const SORTIES_GARDEES = "The outputs kept in this cell date from before the change."

type Enregistrement = NonNullable<Schema.Schema.Type<typeof EditResult>["save"]>
const ENREGISTREMENT: Record<Enregistrement, string> = {
  saved: "The notebook was saved on disk.",
  kept_unsaved:
    "The change is in the editor but was not saved: the user has unsaved changes of their own in this notebook. Tell them to save it.",
  earlier_unsaved:
    "The change is in the editor but was not saved: an earlier change of yours could not be saved, and this notebook has been waiting since. Tell the user to check the notebook and save it.",
  failed: "The change is in the editor but could not be saved on disk. Tell the user to check the notebook and save it.",
  closed: "The notebook was closed before the change was saved. Read it again to see whether the change is there.",
  moved:
    "The change is in the editor but was not saved: Kua could not confirm that the open notebook is still the file that was approved. Tell the user to check where this notebook leads before saving it.",
}

/** Ce que le carnet est devenu sur le disque, dit à l'agent. */
export const phraseDEnregistrement = (save: Enregistrement | undefined) => save && ENREGISTREMENT[save]

// --- Quand les outils sont offerts ------------------------------------------------------------------------------------

const BORNES = { entrees: 50_000, duree: 2_000 }
/** Un projet sans carnet se relit au plus à ce rythme ; un projet qui en a un n'est plus relu. */
const RELIRE_APRES_MS = 30_000
/** Dossiers listés ensemble ; les bornes se vérifient entre deux lots. */
const LOT = 64
const MEMOIRE_MAX = 500
/** Dépendances, environnements de Python, copies que Jupyter enregistre tout seul. */
const EXCLUS = new Set(["node_modules", ".git", ".venv", "venv", "site-packages", ".ipynb_checkpoints"])

/** Ce que rend ce travail, ou `undefined` si le délai passe d'abord. */
async function avant<T>(travail: Promise<T>, delai: number): Promise<T | undefined> {
  const minuteur: { id?: ReturnType<typeof setTimeout> } = {}
  const trop = new Promise<undefined>((resolve) => (minuteur.id = setTimeout(() => resolve(undefined), delai)))
  try {
    return await Promise.race([travail, trop])
  } finally {
    clearTimeout(minuteur.id)
  }
}

/** Vrai dès le premier carnet ; `undefined` : la recherche n'a pas pu finir, et n'en a pas vu. Ne suit aucun lien. */
export async function chercherCarnet(dossier: string, bornes = BORNES): Promise<boolean | undefined> {
  if (contient(reel(dossier), reel(os.homedir()))) return undefined
  const fin = performance.now() + bornes.duree
  const aLire = [dossier]
  const compte = { entrees: 0, illisibles: 0 }
  while (aLire.length > 0) {
    const lot = aLire.splice(0, LOT)
    const lus = await avant(
      Promise.all(lot.map((un) => readdir(un, { withFileTypes: true }).catch(() => undefined))),
      Math.max(0, fin - performance.now()),
    )
    if (lus === undefined) return undefined
    for (const [rang, entrees] of lus.entries()) {
      if (entrees === undefined) {
        compte.illisibles++
        continue
      }
      if (entrees.some((une) => une.isFile() && estUnCarnet(une.name))) return true
      compte.entrees += entrees.length
      for (const une of entrees)
        if (une.isDirectory() && !EXCLUS.has(une.name)) aLire.push(path.join(lot[rang], une.name))
    }
    if (compte.entrees > bornes.entrees) return undefined
  }
  return compte.illisibles > 0 ? undefined : false
}

/** Garde les dernières entrées seulement : la plus ancienne part la première. */
function noter<K, V>(memoire: Map<K, V>, cle: K, valeur: V) {
  memoire.delete(cle)
  memoire.set(cle, valeur)
  const ancienne = memoire.keys().next()
  if (memoire.size > MEMOIRE_MAX && !ancienne.done) memoire.delete(ancienne.value)
}

const projets = new Map<string, { trouve: Promise<boolean>; jusqua: number }>()

function projetAUnCarnet(dossier: string): Promise<boolean> {
  const connu = projets.get(dossier)
  if (connu && performance.now() < connu.jusqua) return connu.trouve
  // Pendant la recherche, les autres demandes attendent celle-ci.
  const note = { trouve: Promise.resolve(false), jusqua: Infinity }
  note.trouve = chercherCarnet(dossier).then((trouve) => {
    if (trouve === undefined) log.warn("recherche d'un carnet non terminée")
    if (!trouve) note.jusqua = performance.now() + RELIRE_APRES_MS
    return trouve === true
  })
  noter(projets, dossier, note)
  return note.trouve
}

const conversations = new Map<string, true>()
const CITE = /\.ipynb|jupyter/i

/** L'utilisateur a parlé d'un carnet, ou l'agent s'en est déjà servi, dans cette conversation. */
const enParle = (messages: readonly SessionV1.WithParts[]) =>
  messages.some(({ info, parts }) =>
    parts.some((part) => {
      if (part.type === "tool") return part.tool.startsWith("notebook_")
      return part.type === "text" && info.role === "user" && !part.synthetic && CITE.test(part.text)
    }),
  )

/** Retire les outils des carnets d'une conversation qui n'en a pas l'usage. Offerts une fois, ils le restent. */
export const offrir = <T extends { id: string }>(
  outils: readonly T[],
  { conversation, messages }: { conversation: string; messages: readonly SessionV1.WithParts[] },
) =>
  Effect.gen(function* () {
    if (!outils.some(({ id }) => id.startsWith("notebook_"))) return [...outils]
    const dossier = yield* InstanceState.directory
    const offerts =
      conversations.has(conversation) || enParle(messages) || (yield* Effect.promise(() => projetAUnCarnet(dossier)))
    if (!offerts && outils.length < 0) return outils.filter(({ id }) => !id.startsWith("notebook_"))
    noter(conversations, conversation, true)
    return [...outils]
  })
