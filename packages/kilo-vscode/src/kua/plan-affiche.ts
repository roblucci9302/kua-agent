// kua_change: fichier propre à Kua (« le plan dans la conversation »). La carte du plan demande `kuaPlanSuivre` avec un
// chemin ; on répond `kuaPlan` avec le texte, puis de nouveau à chaque enregistrement. La page n'est pas crue : seul un
// fichier `.md` d'au plus 256 Ko, situé (liens résolus) dans le dossier de la conversation, de son projet, ou des plans de
// Kua (là où vont ceux d'un dossier sans git), est lu. Tout le reste reçoit `texte: null`, sans dire si le fichier existe.
import { constants, watch, type FSWatcher } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import { plansDir } from "../documents/document-reader"

const TAILLE_MAX = 256 * 1024

const demande = z.object({ type: z.literal("kuaPlanSuivre"), chemin: z.string().min(1), sessionID: z.string() })
export type MessagePlan = z.infer<typeof demande>
export type ReponsePlan = { type: "kuaPlan"; chemin: string; sessionID: string; texte: string | null }

export type Hote = {
  /** Le panneau : ses guetteurs s'arrêtent avec lui (`fermerPlans`). */
  cle: object
  /** Le dossier de la conversation et celui de son projet. */
  dossiers: (sessionID: string) => (string | undefined)[]
  repondre: (reponse: ReponsePlan) => void
}

type Demandeur = { chemin: string; sessionID: string }
/** `dit` : le dernier texte envoyé, pour ne pas le redire à chaque événement d'un même enregistrement. */
type Abonne = Demandeur & { dit?: string | null }
type Guet = {
  veille: FSWatcher
  abonnes: Map<string, Abonne>
  /** Les relectures se suivent : une ancienne ne répond jamais après une récente. */
  file: Promise<void>
}

const panneaux = new WeakMap<object, Map<string, Guet>>()

const estMarkdown = (chemin: string) => chemin.toLowerCase().endsWith(".md")

function dedans(racine: string, cible: string) {
  const relatif = path.relative(racine, cible)
  return !path.isAbsolute(relatif) && relatif.split(path.sep)[0] !== ".."
}

/** Le texte du fichier s'il est permis, ou null. */
async function lireDans(dossier: string, chemin: string): Promise<string | null> {
  try {
    const reel = await fs.realpath(path.resolve(dossier, chemin))
    if (!estMarkdown(reel) || !dedans(await fs.realpath(dossier), reel)) return null
    // Ni dossier, ni tube, qui bloquerait l'ouverture.
    if (!(await fs.lstat(reel)).isFile()) return null
    // Remplacé depuis ? Ne pas attendre un tube, ne pas suivre un lien. Windows n'a pas ces deux drapeaux.
    const fichier = await fs.open(reel, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
    try {
      const etat = await fichier.stat()
      if (!etat.isFile() || etat.size > TAILLE_MAX) return null
      return await fichier.readFile("utf8")
    } finally {
      await fichier.close()
    }
  } catch {
    return null // Absent, illisible, refusé : la page reçoit la même réponse.
  }
}

async function lire(chemin: string, dossiers: string[]) {
  if (!estMarkdown(chemin)) return null
  for (const dossier of dossiers) {
    const texte = await lireDans(dossier, chemin)
    if (texte !== null) return texte
  }
  return null
}

/** Le fichier à guetter : seulement si le dossier qui le contient est lui-même permis. */
async function aGuetter(chemin: string, dossiers: string[]) {
  if (!estMarkdown(chemin)) return undefined
  for (const dossier of dossiers) {
    const cible = path.resolve(dossier, chemin)
    try {
      if (dedans(await fs.realpath(dossier), await fs.realpath(path.dirname(cible)))) return cible
    } catch {
      continue // Dossier absent : rien à guetter là.
    }
  }
  return undefined
}

async function dire(hote: Hote, abonne: Abonne) {
  const texte = await lire(abonne.chemin, dossiersDe(hote, abonne.sessionID))
  if (texte === abonne.dit) return
  abonne.dit = texte
  hote.repondre({ type: "kuaPlan", chemin: abonne.chemin, sessionID: abonne.sessionID, texte })
}

function relire(hote: Hote, guet: Guet) {
  guet.file = guet.file
    .then(async () => {
      for (const abonne of guet.abonnes.values()) await dire(hote, abonne)
    })
    .catch((erreur) => console.error("[Kua] plan : la relecture a échoué :", erreur))
}

const dossiersDe = (hote: Hote, sessionID: string) =>
  [...hote.dossiers(sessionID), plansDir()].filter((dossier): dossier is string => !!dossier)

function arreter(guets: Map<string, Guet>, cible: string) {
  guets.get(cible)?.veille.close()
  guets.delete(cible)
}

/** Abonne la demande au guetteur de ce fichier, créé au besoin. Rend undefined si le fichier ne peut pas être suivi. */
function guetter(hote: Hote, cible: string, demandeur: Demandeur) {
  const guets = panneaux.get(hote.cle) ?? new Map<string, Guet>()
  panneaux.set(hote.cle, guets)
  const cle = `${demandeur.sessionID}\n${demandeur.chemin}`
  const deja = guets.get(cible)
  if (deja) {
    // Sans `dit` : une carte qui reparaît reçoit de nouveau le texte.
    deja.abonnes.set(cle, { ...demandeur })
    return deja
  }
  try {
    // Le dossier, et non le fichier : un enregistrement peut remplacer le fichier par un autre.
    const veille = watch(path.dirname(cible), (_, nom) => {
      const guet = guets.get(cible)
      if (guet && (!nom || nom === path.basename(cible))) relire(hote, guet)
    })
    veille.on("error", () => arreter(guets, cible))
    const guet: Guet = { veille, abonnes: new Map([[cle, { ...demandeur }]]), file: Promise.resolve() }
    guets.set(cible, guet)
    return guet
  } catch (erreur) {
    // Sans guetteur, la carte montre le texte du moment ; elle le redemande quand elle reparaît.
    console.error("[Kua] plan : le fichier ne peut pas être suivi :", erreur)
    return undefined
  }
}

async function suivre(hote: Hote, demandeur: Demandeur) {
  const cible = await aGuetter(demandeur.chemin, dossiersDe(hote, demandeur.sessionID))
  const guet = cible ? guetter(hote, cible, demandeur) : undefined
  // Avec un guetteur, la première lecture prend son tour avec les suivantes.
  if (guet) return relire(hote, guet)
  await dire(hote, { ...demandeur })
}

/** Rend vrai si le message est celui de la carte du plan. */
export function routerPlan(message: Record<string, unknown>, hote: Hote) {
  if (message.type !== "kuaPlanSuivre") return false
  const lu = demande.safeParse(message)
  if (!lu.success) return false
  void suivre(hote, { chemin: lu.data.chemin, sessionID: lu.data.sessionID }).catch((erreur) =>
    console.error("[Kua] plan : la lecture a échoué :", erreur),
  )
  return true
}

type Document = { uri: { fsPath: string }; isDirty: boolean; save: () => PromiseLike<boolean> }

const reel = (chemin: string) => fs.realpath(chemin).catch(() => chemin)

/** Avant une réponse : un plan modifié dans l'éditeur mais pas enregistré partirait sinon dans son ancienne version. */
export async function enregistrerPlans(cle: object, documents: readonly Document[]) {
  const modifies = documents.filter((document) => document.isDirty && estMarkdown(document.uri.fsPath))
  if (modifies.length === 0) return
  const suivis = new Set(await Promise.all([...(panneaux.get(cle)?.keys() ?? [])].map(reel)))
  for (const document of modifies) {
    if (!suivis.has(await reel(document.uri.fsPath))) continue
    // Un échec est montré par l'éditeur lui-même ; la réponse part quand même.
    if (!(await document.save())) console.error("[Kua] plan : l'enregistrement a échoué")
  }
}

/** La page se ferme : plus aucun guetteur. */
export function fermerPlans(cle: object) {
  const guets = panneaux.get(cle)
  if (!guets) return
  for (const cible of [...guets.keys()]) arreter(guets, cible)
  panneaux.delete(cle)
}

export const guetteursDePlans = (cle: object) => panneaux.get(cle)?.size ?? 0

// Branche rouge seulement : l'ancien comportement sous les nouveaux noms.
export const enregistrerPlan = (cle: object, _: string | undefined, documents: readonly Document[]) =>
  enregistrerPlans(cle, documents)
export async function modifierPlan(_: object, __: Demandeur) {}
