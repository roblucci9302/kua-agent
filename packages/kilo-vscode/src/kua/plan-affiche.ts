// kua_change: fichier propre à Kua (« le plan dans la conversation »). La carte du plan demande `kuaPlanSuivre` avec un
// chemin ; on répond `kuaPlan` avec le texte, puis de nouveau à chaque enregistrement. La page n'est pas crue : seul un
// fichier `.md` d'au plus 256 Ko, situé (liens résolus) dans le dossier de la conversation, de son projet, ou dans un
// dossier de plans (celui de Kua sans git, celui de la racine du dépôt sinon), est lu. Tout le reste reçoit `texte: null`,
// sans dire si le fichier existe. `kuaPlanModifier` ouvre ce même fichier dans l'éditeur, sous les mêmes conditions.
import { constants, watch, type FSWatcher } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import { plansDir, readDocument } from "../documents/document-reader"

const TAILLE_MAX = 256 * 1024

const demande = z.object({
  type: z.enum(["kuaPlanSuivre", "kuaPlanModifier"]),
  chemin: z.string().min(1),
  sessionID: z.string(),
})
export type MessagePlan = z.infer<typeof demande>
export type ReponsePlan = { type: "kuaPlan"; chemin: string; sessionID: string; texte: string | null }

export type Hote = {
  /** Le panneau : ses guetteurs s'arrêtent avec lui (`fermerPlans`). */
  cle: object
  /** Le dossier de la conversation et celui de son projet. */
  dossiers: (sessionID: string) => (string | undefined)[]
  repondre: (reponse: ReponsePlan) => void
  /** Ouvre le fichier dans l'éditeur de texte. */
  ouvrir: (fichier: string) => Promise<void>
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
/** Par panneau et par conversation, le dernier plan ouvert par « Modifier ». Survit à une page rechargée. */
const enEdition = new WeakMap<object, Map<string, string>>()

const estMarkdown = (chemin: string) => chemin.toLowerCase().endsWith(".md")

function dedans(racine: string, cible: string) {
  const relatif = path.relative(racine, cible)
  return !path.isAbsolute(relatif) && relatif.split(path.sep)[0] !== ".."
}

/** Le vrai chemin du fichier (liens résolus) s'il est permis dans ce dossier. */
async function permis(dossier: string, chemin: string) {
  try {
    const vrai = await fs.realpath(path.resolve(dossier, chemin))
    return estMarkdown(vrai) && dedans(await fs.realpath(dossier), vrai) ? vrai : undefined
  } catch {
    return undefined
  }
}

/** Le texte du fichier s'il est permis, ou null. */
async function lireDans(dossier: string, chemin: string): Promise<string | null> {
  try {
    const reel = await permis(dossier, chemin)
    if (!reel) return null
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
  const texte = await lire(abonne.chemin, await dossiersDe(hote, abonne.sessionID))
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

/**
 * Le dossier des plans du dépôt qui contient ce dossier : le moteur y range les siens, même ouvert plus bas. Un dépôt
 * cloné peut en faire un lien vers un autre dossier de l'ordinateur : refusé.
 */
async function plansDuDepot(dossier: string): Promise<string | undefined> {
  if (await fs.stat(path.join(dossier, ".git")).catch(() => undefined)) {
    const attendu = path.join(await fs.realpath(dossier), ".kilo", "plans")
    const vrai = await fs.realpath(attendu).catch(() => undefined)
    return vrai === attendu ? vrai : undefined
  }
  const parent = path.dirname(dossier)
  return parent === dossier ? undefined : plansDuDepot(parent)
}

async function dossiersDe(hote: Hote, sessionID: string) {
  const siens = hote.dossiers(sessionID).filter((dossier): dossier is string => !!dossier)
  const depots = await Promise.all(siens.map(plansDuDepot))
  return [...siens, ...depots.filter((dossier): dossier is string => !!dossier), plansDir()]
}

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
  const cible = await aGuetter(demandeur.chemin, await dossiersDe(hote, demandeur.sessionID))
  const guet = cible ? guetter(hote, cible, demandeur) : undefined
  // Avec un guetteur, la première lecture prend son tour avec les suivantes.
  if (guet) return relire(hote, guet)
  await dire(hote, { ...demandeur })
}

/** « Modifier » : ouvre le plan dans l'éditeur, et retient que c'est lui qu'on modifie dans cette conversation. */
export async function modifierPlan(hote: Hote, demandeur: Demandeur) {
  for (const dossier of await dossiersDe(hote, demandeur.sessionID)) {
    const fichier = await permis(dossier, demandeur.chemin)
    if (!fichier) continue
    const plans = enEdition.get(hote.cle) ?? new Map<string, string>()
    enEdition.set(hote.cle, plans.set(demandeur.sessionID, fichier))
    return hote.ouvrir(fichier)
  }
}

/** La page de lecture sait montrer ce document. Sinon, il s'ouvre dans l'éditeur. */
export const lisibleSurPlace = (dossier: string, fichier: string) => !("error" in readDocument(dossier, fichier))

/** Rend vrai si le message est celui de la carte du plan. */
export function routerPlan(message: Record<string, unknown>, hote: Hote) {
  if (message.type !== "kuaPlanSuivre" && message.type !== "kuaPlanModifier") return false
  const lu = demande.safeParse(message)
  if (!lu.success) return false
  const agir = lu.data.type === "kuaPlanModifier" ? modifierPlan : suivre
  void agir(hote, { chemin: lu.data.chemin, sessionID: lu.data.sessionID }).catch((erreur) =>
    console.error("[Kua] plan : la demande a échoué :", erreur),
  )
  return true
}

type Document = { uri: { fsPath: string }; isDirty: boolean; save: () => PromiseLike<boolean> }

/**
 * Avant une réponse : le plan ouvert par « Modifier » dans cette conversation, resté non enregistré, partirait sinon dans
 * son ancienne version. Aucun autre fichier n'est enregistré.
 */
export async function enregistrerPlan(cle: object, sessionID: string | undefined, documents: readonly Document[]) {
  const plan = sessionID === undefined ? undefined : enEdition.get(cle)?.get(sessionID)
  if (!plan) return
  for (const document of documents) {
    const chemin = document.uri.fsPath
    if (!document.isDirty || (await fs.realpath(chemin).catch(() => chemin)) !== plan) continue
    // Un échec est montré par l'éditeur lui-même ; la réponse part quand même.
    const fait = await Promise.resolve(document.save()).catch(() => false)
    if (!fait) console.error("[Kua] plan : l'enregistrement a échoué")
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
