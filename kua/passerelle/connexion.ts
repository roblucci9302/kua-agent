// La connexion par un lien reçu par e-mail (`/compte/…`), et l'administration des invitations (`/admin/…`).
// Qui demande un lien garde le vérificateur ; qui ouvre le lien reçoit le code. Il faut les deux pour un jeton :
// demander un lien au nom d'une invitée et attendre son clic ne donne rien.
import { defiDe, empreinte, estSecret, lireJeton, tirerSecret } from "./acces.ts"
import type { Comptes, Limites, TentativeLue } from "./comptes.ts"
import { RefusKua, codeDe } from "./erreurs.ts"
import { lireAuPlus } from "./octets.ts"
import type { ServiceComptes } from "./service.ts"
import { estObjet } from "./types.ts"
import type { ActionCompte, EntreeJournal, Journal, Objet, Suivi } from "./types.ts"

export type Connexion = {
  comptes: Comptes
  service: ServiceComptes
  /** Adresse de ce serveur, mise dans les liens : celle de la demande pourrait être choisie par un attaquant. */
  adressePublique: string
  /** Sans lui, les routes d'administration n'existent pas. */
  secretAdmin?: string
  /** Reçoit le travail qui suit la réponse ; il ne rejette jamais. Un hébergeur doit rester éveillé jusqu'à sa fin. */
  apresReponse: (travail: Promise<void>) => void
  limites?: Partial<Limites>
  /** Adresse réseau du demandeur, si l'hébergeur la donne de façon sûre. */
  source?: (requete: Request) => string | undefined
}

type Contexte = Omit<Connexion, "limites"> & { limites: Limites; horloge: () => Date; journal: Journal }
type Route = { action: ActionCompte; traiter: (contexte: Contexte, requete: Request, suivi: Suivi) => Promise<Response> }
/** Rend la réponse d'une route de compte ou d'administration ; `undefined` si la demande n'en est pas une. */
export type TrouverRoute = (requete: Request) => Promise<((suivi: Suivi) => Promise<Response>) | undefined>

const JOUR_MS = 24 * 60 * 60 * 1000
const DUREE_TENTATIVE_MS = 15 * 60 * 1000
const DUREE_JETON_MS = 180 * JOUR_MS
const LIMITES: Limites = {
  adresseParQuart: 3,
  adresseParJour: 10,
  totalParJour: 100,
  ouvertes: 50,
  sourceParQuart: 10,
}
const CORPS_MAX_OCTETS = 4 * 1024
const PREFIXE_JETON = "kua_"
/** L'adresse que Kua, installé, a déclarée au système. */
const ADRESSE_KUA = "kua://kua.agent/kua/connexion"
const ADRESSE_MAX = 254
/** Un seul destinataire, en ASCII : rien qu'une messagerie puisse lire comme deux adresses ou un en-tête. */
const FORME_ADRESSE = /^[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z\d-]+(\.[A-Za-z\d-]+)*$/

function normaliserAdresse(recue: unknown): string | undefined {
  if (typeof recue !== "string") return undefined
  const adresse = recue.trim()
  // La forme d'abord : les minuscules changent certaines lettres étrangères en lettres ASCII.
  return adresse.length <= ADRESSE_MAX && FORME_ADRESSE.test(adresse) ? adresse.toLowerCase() : undefined
}

/** Le corps JSON ; vide s'il est trop long ou illisible, et chaque route le refuse alors à sa façon. */
async function lireCorps(requete: Request): Promise<Objet> {
  const { octets, entier } = await lireAuPlus(requete.body, CORPS_MAX_OCTETS)
  if (!entier) return {}
  try {
    const lu: unknown = JSON.parse(new TextDecoder().decode(octets))
    return estObjet(lu) ? lu : {}
  } catch {
    return {}
  }
}

const enDate = (instant: number) => new Date(instant).toISOString()

function repondre(suivi: Suivi, corps: Objet, compte?: string): Response {
  suivi.noter({ ...suivi.connu, evenement: "fin", statut: 200, ...(compte === undefined ? {} : { compte }) })
  return Response.json(corps)
}

// --- Demander un lien ---------------------------------------------------------------------------

type DemandeLien = { adresse: string; defi: string; tentative: string; source?: string; instant: number; echeance: number }

const composerRetour = ({ adressePublique }: Contexte, secret: string) =>
  `${adressePublique}/compte/retour?retour=${secret}`

async function envoyerLien(contexte: Contexte, demande: DemandeLien): Promise<EntreeJournal> {
  const { comptes, service, limites } = contexte
  const secret = tirerSecret()
  const retour = await empreinte(secret)
  const ouverture = await comptes.ouvrirTentative({ ...demande, retour, limites })
  if (!ouverture.ouverte) return { evenement: "refus", action: "envoi", cause: ouverture.motif }
  const { adresse, compte, essai } = ouverture
  if (essai) return { evenement: "fin", action: "envoi", compte, cause: "essai" } // l'administration prendra le lien
  await comptes.garderEtat(retour, await service.envoyerLien({ adresse, retour: composerRetour(contexte, secret) }))
  return { evenement: "fin", action: "envoi", compte }
}

/** La même réponse pour tous, partie avant toute recherche : ni elle ni sa durée ne disent qui est invité. */
async function demanderLien(contexte: Contexte, requete: Request, suivi: Suivi): Promise<Response> {
  const corps = await lireCorps(requete)
  const adresse = normaliserAdresse(corps.adresse)
  if (adresse === undefined || !estSecret(corps.defi)) throw new RefusKua(400, "kua_demande", { motif: "forme" })
  const tentative = tirerSecret()
  const source = contexte.source?.(requete)
  const instant = contexte.horloge().getTime()
  const echeance = instant + DUREE_TENTATIVE_MS
  const demande = { adresse, defi: corps.defi, tentative, instant, echeance, ...(source === undefined ? {} : { source }) }
  const reponsePartie = new Promise<void>((resoudre) => setTimeout(resoudre, 0))
  const travail = reponsePartie
    .then(() => envoyerLien(contexte, demande))
    .catch((erreur): EntreeJournal => ({ evenement: "panne", action: "envoi", cause: codeDe(erreur) }))
    .then(contexte.journal)
  contexte.apresReponse(travail)
  return repondre(suivi, { tentative, expire: enDate(echeance) })
}

// --- Ouvrir le lien -----------------------------------------------------------------------------

function renvoyerVersKua(parametres: Record<string, string>): Response {
  const location = `${ADRESSE_KUA}?${new URLSearchParams(parametres)}`
  return new Response(null, { status: 302, headers: { location, "referrer-policy": "no-referrer" } })
}

/** Fait confirmer l'adresse par le service, puis pose le code. `undefined` : le lien n'est plus valable. */
async function confirmer(contexte: Contexte, retour: string, lue: TentativeLue, parametres: URLSearchParams) {
  if (!lue.ouverte || lue.etat === undefined) return undefined
  const confirmee = await contexte.service.confirmer({ parametres, etat: lue.etat })
  if (normaliserAdresse(confirmee) !== lue.adresse) return undefined
  const code = tirerSecret()
  const instant = contexte.horloge().getTime()
  const pose = await contexte.comptes.poserCode({ retour, code: await empreinte(code), instant })
  return pose ? code : undefined
}

/** Un navigateur attend ici : toute fin, même une panne, le renvoie vers Kua. */
async function ouvrirLien(contexte: Contexte, requete: Request, suivi: Suivi): Promise<Response> {
  const { retour: secret, ...reste } = Object.fromEntries(new URL(requete.url).searchParams)
  const echec: Record<string, string> = { erreur: "expire" }
  const fin: EntreeJournal = { ...suivi.connu, evenement: "refus", statut: 302, code: "kua_connexion" }
  try {
    const retour = estSecret(secret) ? await empreinte(secret) : undefined
    const instant = contexte.horloge().getTime()
    const lue = retour === undefined ? undefined : await contexte.comptes.tentativeDuRetour(retour, instant)
    if (retour !== undefined && lue) {
      const { tentative } = lue
      echec.tentative = tentative
      const code = await confirmer(contexte, retour, lue, new URLSearchParams(reste))
      if (code !== undefined) {
        suivi.noter({ ...suivi.connu, evenement: "fin", statut: 302 })
        return renvoyerVersKua({ tentative, code })
      }
    }
    suivi.noter(fin)
  } catch (erreur) {
    suivi.noter({ ...fin, evenement: "panne", cause: codeDe(erreur) })
  }
  return renvoyerVersKua(echec)
}

// --- Échanger, et se déconnecter ------------------------------------------------------------------

async function echanger({ comptes, horloge }: Contexte, requete: Request, suivi: Suivi): Promise<Response> {
  const { tentative, verificateur, code } = await lireCorps(requete)
  // Un seul refus pour tout : dire lequel des trois est faux aiderait à deviner, ou dirait qui est invité.
  const refus = new RefusKua(401, "kua_connexion")
  if (!estSecret(tentative) || !estSecret(verificateur) || !estSecret(code)) throw refus
  const jeton = `${PREFIXE_JETON}${tirerSecret()}`
  const instant = horloge().getTime()
  const echeance = instant + DUREE_JETON_MS
  const compte = await comptes.echanger({
    tentative,
    defi: await defiDe(verificateur),
    code: await empreinte(code),
    jeton: await empreinte(jeton),
    instant,
    echeance,
  })
  if (compte === undefined) throw refus
  return repondre(suivi, { jeton, expire: enDate(echeance) }, compte)
}

async function deconnecter({ comptes }: Contexte, requete: Request, suivi: Suivi): Promise<Response> {
  const jeton = lireJeton(requete.headers)
  const compte = jeton === undefined ? undefined : await comptes.fermerJeton(await empreinte(jeton))
  if (compte === undefined) throw new RefusKua(401, "kua_session")
  suivi.noter({ ...suivi.connu, evenement: "fin", statut: 204, compte })
  return new Response(null, { status: 204 })
}

// --- Administrer ----------------------------------------------------------------------------------

const refuserAdmin = (motif: string, phrase: string) => new RefusKua(400, "kua_demande", { motif, phrase })

function exigerAdresse(recue: unknown): string {
  const adresse = normaliserAdresse(recue)
  if (adresse === undefined) throw refuserAdmin("forme", "Adresse e-mail absente ou mal écrite.")
  return adresse
}

async function inviter({ comptes, service }: Contexte, requete: Request, suivi: Suivi): Promise<Response> {
  const { adresse: recue, essai = false } = await lireCorps(requete)
  const adresse = exigerAdresse(recue)
  if (typeof essai !== "boolean") throw refuserAdmin("forme", "« essai » vaut true ou false.")
  const invitation = await comptes.inviter(adresse, essai)
  if (!invitation) throw refuserAdmin("marque", "Cette adresse porte déjà l'autre marque « essai », qui ne change jamais.")
  await service.preparer(adresse) // en panne : recommencer l'invitation suffit
  return repondre(suivi, invitation, invitation.compte)
}

async function revoquer({ comptes, service }: Contexte, requete: Request, suivi: Suivi): Promise<Response> {
  const adresse = exigerAdresse((await lireCorps(requete)).adresse)
  const compte = await comptes.revoquer(adresse)
  if (compte === undefined) throw refuserAdmin("inconnue", "Cette adresse n'a jamais été invitée.")
  await service.retirer(adresse) // après la coupure, qui ne doit dépendre de personne
  return repondre(suivi, { compte }, compte)
}

/** Le lien d'une tentative en attente, pour une invitation d'essai seulement : le magasin refuse les autres. */
async function lienEssai(contexte: Contexte, requete: Request, suivi: Suivi): Promise<Response> {
  const { comptes, service, horloge } = contexte
  const demandee = exigerAdresse((await lireCorps(requete)).adresse)
  const secret = tirerSecret()
  const retour = await empreinte(secret)
  const adresse = await comptes.remplacerRetour({ adresse: demandee, retour, instant: horloge().getTime() })
  if (adresse === undefined)
    throw refuserAdmin("inconnue", "Aucune demande de lien en attente pour une invitation d'essai à cette adresse.")
  const { lien, etat } = await service.lienSansEnvoi({ adresse, retour: composerRetour(contexte, secret) })
  await comptes.garderEtat(retour, etat)
  return repondre(suivi, { lien })
}

// --- Trouver la route -----------------------------------------------------------------------------

const PUBLIQUES = new Map<string, Route>([
  ["POST /compte/lien", { action: "lien", traiter: demanderLien }],
  ["GET /compte/retour", { action: "retour", traiter: ouvrirLien }],
  ["POST /compte/jeton", { action: "jeton", traiter: echanger }],
  ["POST /compte/deconnexion", { action: "deconnexion", traiter: deconnecter }],
])
const ADMINISTRATION = new Map<string, Route>([
  ["POST /admin/inviter", { action: "inviter", traiter: inviter }],
  ["POST /admin/revoquer", { action: "revoquer", traiter: revoquer }],
  ["POST /admin/lien-essai", { action: "lien-essai", traiter: lienEssai }],
])

/** Compare deux condensés : la durée de la comparaison ne dit rien du secret. */
async function estAdmin({ secretAdmin }: Contexte, requete: Request): Promise<boolean> {
  const recu = lireJeton(requete.headers)
  if (secretAdmin === undefined || recu === undefined) return false
  return (await empreinte(recu)) === (await empreinte(secretAdmin))
}

export function creerConnexion(connexion: Connexion, horloge: () => Date, journal: Journal): TrouverRoute {
  const contexte: Contexte = { ...connexion, limites: { ...LIMITES, ...connexion.limites }, horloge, journal }
  return async (requete) => {
    const nom = `${requete.method} ${new URL(requete.url).pathname}`
    const administration = ADMINISTRATION.get(nom)
    const route = administration && (await estAdmin(contexte, requete)) ? administration : PUBLIQUES.get(nom)
    if (!route) return undefined
    return (suivi) => {
      suivi.connu.action = route.action
      return route.traiter(contexte, requete, suivi)
    }
  }
}
