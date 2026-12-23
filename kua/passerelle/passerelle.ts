// Le chemin d'une demande : jeton, route, corps, réservation, appel, relais, règlement.
import { empreinte, entetesAmont, lireJeton } from "./acces.ts"
import { preparer } from "./demande.ts"
import type { DemandePrete } from "./demande.ts"
import { ecrireErreurDeFlux, lireErreurDeFlux } from "./erreurs-flux.ts"
import { RefusKua, codeDe, jamaisPartie, refusDeLAmont, reponseErreur } from "./erreurs.ts"
import { FOURNISSEURS, decouper, estListeModeles, trouverAppel } from "./fournisseurs.ts"
import type { Compte, Magasin } from "./magasin.ts"
import { lireAuPlus } from "./octets.ts"
import { TABLE, coutReel, coutSortieSeule } from "./prix.ts"
import type { Modele } from "./prix.ts"
import { relayer } from "./relais.ts"
import { creerFiltreJson, creerFiltreSse } from "./sse.ts"
import type { SurDonnees } from "./sse.ts"
import { USAGE_NUL } from "./types.ts"
import type { EntreeJournal, Journal, NomFournisseur, Objet, Reglages } from "./types.ts"
import { creerCompteur, estObjet } from "./usage.ts"
import type { Compteur } from "./usage.ts"

export type Dependances = {
  reglages: Reglages
  magasin: Magasin
  journal: Journal
  table?: readonly Modele[]
  /** `fetch` par défaut ; remplacé dans les essais. */
  appeler?: (adresse: string, options: RequestInit) => Promise<Response>
  horloge?: () => Date
}

type Outils = Required<Dependances>
/** Ce qu'on sait de la demande en cours ; `noter` écrit son unique ligne de journal. */
type Suivi = { connu: Partial<EntreeJournal>; noter: (fin: EntreeJournal) => void }
type Engagement = { id: string; prete: DemandePrete; fournisseur: NomFournisseur }

const LONGUEUR_JOUR = "AAAA-MM-JJ".length
/** Assez pour reconnaître une erreur ; le reste n'est pas lu. */
const ERREUR_LUE_OCTETS = 64 * 1024

async function identifier(requete: Request, fournisseur: NomFournisseur | undefined, magasin: Magasin): Promise<Compte> {
  const jeton = lireJeton(requete.headers, fournisseur)
  const compte = jeton === undefined ? undefined : await magasin.compteDuJeton(await empreinte(jeton))
  if (!compte || compte.revoque) throw new RefusKua(401, "kua_session")
  return compte
}

function listerModeles(table: readonly Modele[]): Response {
  const modeles = table.map(({ fournisseur, id, role, sortieMax }) => ({ fournisseur, modele: id, role, sortieMax }))
  return Response.json({ modeles })
}

/** Une demande que même un compte neuf ne pourrait pas payer : trop longue, ou plafond réglé trop bas. */
function verifierTaille({ reglages }: Outils, { modele, montant, sortie }: DemandePrete): void {
  const plafond = Math.min(reglages.plafonds.compte, reglages.plafonds.global)
  if (montant <= plafond) return
  if (coutSortieSeule(modele, sortie) > plafond) throw new RefusKua(402, "kua_plafond", { motif: "sortie" })
  throw new RefusKua(413, "kua_contexte", { motif: "plafond" })
}

async function engager(outils: Outils, compte: Compte, fournisseur: NomFournisseur, prete: DemandePrete) {
  const reservation = await outils.magasin.reserver({
    compte: compte.id,
    jour: outils.horloge().toISOString().slice(0, LONGUEUR_JOUR),
    fournisseur,
    modele: prete.modele.id,
    montant: prete.montant,
    plafonds: outils.reglages.plafonds,
  })
  if (!reservation.accordee) throw new RefusKua(402, "kua_plafond", { motif: reservation.plafond })
  return { id: reservation.id, prete, fournisseur }
}

/** Règle au coût réel si l'usage final est connu, sinon au montant réservé. */
async function regler(
  { magasin }: Outils,
  { id, prete }: Engagement,
  { connu, noter }: Suivi,
  usageFinal: EntreeJournal["usage"],
  fin: Partial<EntreeJournal>,
): Promise<void> {
  const interrompue = usageFinal === undefined
  const usage = usageFinal ?? { ...USAGE_NUL }
  const cout = usageFinal ? coutReel(prete.modele, usageFinal) : prete.montant
  const entree: EntreeJournal = { ...connu, evenement: "fin", usage, coutNanodollars: cout, interrompue, ...fin }
  try {
    await magasin.regler(id, { usage, cout, interrompue })
    noter(entree)
  } catch (erreur) {
    // La réservation reste engagée : la dépense est majorée, jamais oubliée.
    noter({ ...entree, evenement: "panne", cause: `magasin_${codeDe(erreur)}` })
  }
}

async function debutDuTexte(reponse: Response): Promise<string> {
  try {
    return new TextDecoder().decode((await lireAuPlus(reponse.body, ERREUR_LUE_OCTETS)).octets)
  } catch {
    return "" // erreur de l'amont coupée en route : son statut suffit à la classer
  }
}

async function appelerAmont(
  outils: Outils,
  engagement: Engagement,
  suivi: Suivi,
  adresse: string,
  options: RequestInit,
): Promise<Response> {
  let reponse: Response
  try {
    reponse = await outils.appeler(adresse, options)
  } catch (erreur) {
    const code = codeDe(erreur)
    if (jamaisPartie(code)) await outils.magasin.rendre(engagement.id)
    else await regler(outils, engagement, suivi, undefined, { evenement: "panne", statut: 502, cause: code })
    throw new RefusKua(502, "kua_passager", { motif: code })
  }
  if (reponse.ok) return reponse
  const texte = await debutDuTexte(reponse)
  await outils.magasin.rendre(engagement.id)
  throw refusDeLAmont(engagement.fournisseur, reponse.status, texte, reponse.headers.get("retry-after"))
}

/** `undefined` : `[DONE]`, ou un événement qui n'est pas un objet JSON. Rien à y lire, il passe. */
function lireObjet(donnees: string): Objet | undefined {
  try {
    const valeur: unknown = JSON.parse(donnees)
    return estObjet(valeur) ? valeur : undefined
  } catch {
    return undefined
  }
}

/** Examine chaque événement : l'usage est compté, une erreur de l'amont est remplacée par la nôtre. */
function creerExamen(fournisseur: NomFournisseur, compteur: Compteur, { connu }: Suivi): SurDonnees {
  let vus = 0
  return (donnees) => {
    const evenement = lireObjet(donnees)
    if (!evenement) return undefined
    vus += 1
    compteur.lire(evenement)
    const refus = lireErreurDeFlux(fournisseur, evenement)
    if (!refus) return undefined
    connu.code = refus.code
    return ecrireErreurDeFlux(FOURNISSEURS[fournisseur].format, refus, vus === 1)
  }
}

function relayerReponse(
  outils: Outils,
  engagement: Engagement,
  suivi: Suivi,
  reponse: Response,
  coupure: AbortController,
): Response {
  const type = reponse.headers.get("content-type") ?? "application/json"
  const compteur = creerCompteur(FOURNISSEURS[engagement.fournisseur].format)
  const surDonnees = creerExamen(engagement.fournisseur, compteur, suivi)
  const corps = relayer({
    corps: reponse.body ?? new Blob([]).stream(),
    filtre: type.startsWith("text/event-stream") ? creerFiltreSse(surDonnees) : creerFiltreJson(surDonnees),
    clore: () => regler(outils, engagement, suivi, compteur.final(), { statut: reponse.status }),
    couper: () => coupure.abort(),
  })
  return new Response(corps, { status: reponse.status, headers: { "content-type": type } })
}

/** Suit le départ du client : son abandon coupe l'appel à l'amont. */
function lierCoupure(signal: AbortSignal): AbortController {
  const coupure = new AbortController()
  if (signal.aborted) coupure.abort()
  signal.addEventListener("abort", () => coupure.abort(), { once: true })
  return coupure
}

async function traiter(outils: Outils, requete: Request, suivi: Suivi): Promise<Response> {
  const adresse = new URL(requete.url)
  const cible = decouper(adresse)
  const compte = await identifier(requete, cible?.fournisseur, outils.magasin)
  suivi.connu.compte = compte.id
  if (estListeModeles(requete.method, adresse)) {
    suivi.noter({ ...suivi.connu, evenement: "fin", statut: 200 })
    return listerModeles(outils.table)
  }
  const appel = cible && trouverAppel(cible.fournisseur, cible.reste, adresse.search)
  if (!cible || !appel || requete.method !== "POST") throw new RefusKua(400, "kua_route", { motif: "chemin" })

  const { fournisseur } = cible
  const { cle, adresse: base } = outils.reglages.fournisseurs[fournisseur]
  suivi.connu.fournisseur = fournisseur
  if (!cle) throw new RefusKua(424, "kua_fournisseur", { motif: "cle_absente" })
  const prete = await preparer(requete, fournisseur, appel, outils.table)
  suivi.connu.modele = prete.modele.id
  suivi.connu.champsRetires = prete.champsRetires

  verifierTaille(outils, prete)
  const coupure = lierCoupure(requete.signal)
  const partir = () => new RefusKua(400, "kua_demande", { motif: "client_parti" })
  if (coupure.signal.aborted) throw partir()
  const engagement = await engager(outils, compte, fournisseur, prete)
  if (coupure.signal.aborted) {
    await outils.magasin.rendre(engagement.id)
    throw partir()
  }
  const reponse = await appelerAmont(outils, engagement, suivi, `${base}/${appel.suffixe}`, {
    method: "POST",
    headers: entetesAmont(fournisseur, cle, requete.headers),
    body: prete.corps,
    redirect: "manual",
    signal: coupure.signal,
  })
  return relayerReponse(outils, engagement, suivi, reponse, coupure)
}

function ouvrirSuivi(journal: Journal): Suivi {
  const debut = performance.now()
  let note = false
  return {
    connu: {},
    noter: (fin) => {
      if (note) return
      note = true
      journal({ ...fin, dureeMs: Math.round(performance.now() - debut) })
    },
  }
}

export function creerPasserelle(dependances: Dependances): (requete: Request) => Promise<Response> {
  const outils: Outils = {
    table: TABLE,
    appeler: (adresse, options) => fetch(adresse, options),
    horloge: () => new Date(),
    ...dependances,
  }
  return async (requete) => {
    const suivi = ouvrirSuivi(outils.journal)
    try {
      return await traiter(outils, requete, suivi)
    } catch (erreur) {
      const attendu = erreur instanceof RefusKua
      const refus = attendu ? erreur : new RefusKua(503, "kua_passager", { motif: `interne_${codeDe(erreur)}` })
      const { statut, code, motif } = refus
      const cause = motif === undefined ? {} : { cause: motif }
      suivi.noter({ ...suivi.connu, evenement: attendu ? "refus" : "panne", statut, code, ...cause })
      const fournisseur = decouper(new URL(requete.url))?.fournisseur
      return reponseErreur(fournisseur && FOURNISSEURS[fournisseur].format, refus)
    }
  }
}
