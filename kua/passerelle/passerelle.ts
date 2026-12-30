// Le chemin d'une demande : jeton, route, corps, réservation, appel, relais, règlement.
import { empreinte, entetesAmont, lireEmploi, lireJeton } from "./acces.ts"
import { creerConnexion } from "./connexion.ts"
import type { Connexion, TrouverRoute } from "./connexion.ts"
import { preparer } from "./demande.ts"
import type { DemandePrete } from "./demande.ts"
import { REFUS_ILLISIBLE, ecrireErreurDeFlux, lireErreurDeFlux } from "./erreurs-flux.ts"
import { RefusKua, codeDe, jamaisPartie, refusDeLAmont, refusPlafondCompletion, refusSimultanees, reponseErreur } from "./erreurs.ts"
import { FOURNISSEURS, OUVERTS, decouper, estListeModeles, trouverAppel } from "./fournisseurs.ts"
import { annoncerModeles } from "./liste.ts"
import type { Compte, Magasin } from "./magasin.ts"
import { lireAuPlus } from "./octets.ts"
import { TABLE, coutReel, coutSortieSeule, estAbordable, estOuvert } from "./prix.ts"
import type { Modele } from "./prix.ts"
import { relayer } from "./relais.ts"
import { ILLISIBLE, creerFiltreJson, creerFiltreSse } from "./sse.ts"
import type { SurEvenement } from "./sse.ts"
import { USAGE_NUL } from "./types.ts"
import type { Emploi, EntreeJournal, Enveloppe, Journal, NomFournisseur, Reglages, Suivi } from "./types.ts"
import { creerCompteur } from "./usage.ts"
import type { Compteur } from "./usage.ts"

export type Dependances = {
  reglages: Reglages
  magasin: Magasin
  journal: Journal
  table?: readonly Modele[]
  /** `fetch` par défaut ; remplacé dans les essais. */
  appeler?: (adresse: string, options: RequestInit) => Promise<Response>
  horloge?: () => Date
  /** Fournisseurs servis ; par défaut, ceux que `fournisseurs.ts` ne ferme pas. Remplacé dans les essais. */
  ouverts?: readonly NomFournisseur[]
  /** Durée la plus longue d'un appel. */
  dureeMaxMs?: number
  /** Comptes sur invitation. Absent : seuls les jetons du magasin ouvrent, et les routes de compte n'existent pas. */
  connexion?: Connexion
  /** Banc public seulement : le coût écrit par le fournisseur règle la demande, même plus bas que la table. Faux par défaut. */
  coutEcritFaitFoi?: boolean
}

type Outils = Required<Omit<Dependances, "connexion">> & Pick<Dependances, "connexion">
type Engagement = { id: string; prete: DemandePrete; fournisseur: NomFournisseur }

/** Au-delà, l'appel est coupé et sa place se rouvre. La plus longue sortie permise, 64 000 jetons, y tient à 36 par seconde. */
const DUREE_MAX_MS = 30 * 60 * 1000
const LONGUEUR_JOUR = "AAAA-MM-JJ".length
/** Assez pour reconnaître une erreur ; le reste n'est pas lu. */
const ERREUR_LUE_OCTETS = 64 * 1024
/** Un millionième de dollar : en deçà, le fournisseur et la table ont seulement arrondi autrement. */
const ECART_D_ARRONDI = 1_000

/** Le jeton d'un compte sur invitation d'abord, puis un jeton fixe. */
async function trouverCompte({ connexion, magasin, horloge }: Outils, jeton: string): Promise<Compte | undefined> {
  const marque = await empreinte(jeton)
  const invite = await connexion?.comptes.compteDuJeton(marque, horloge().getTime())
  return invite ?? magasin.compteDuJeton(marque)
}

async function identifier(outils: Outils, requete: Request, fournisseur: NomFournisseur | undefined): Promise<Compte> {
  const jeton = lireJeton(requete.headers, fournisseur)
  const compte = jeton === undefined ? undefined : await trouverCompte(outils, jeton)
  if (!compte || compte.revoque) throw new RefusKua(401, "kua_session")
  return compte
}

/** Une demande que l'ensemble ne pourrait jamais payer : trop longue, ou plafond réglé trop bas. */
function verifierTaille({ reglages }: Outils, { modele, montant, sortie }: DemandePrete): void {
  const { global } = reglages.plafonds
  if (montant <= global) return
  if (coutSortieSeule(modele, sortie) > global) throw new RefusKua(402, "kua_plafond", { motif: "sortie" })
  throw new RefusKua(413, "kua_contexte", { motif: "plafond" })
}

const enveloppeDe = ({ plafonds, simultanees, completion }: Reglages, emploi: Emploi): Enveloppe =>
  emploi === "completion" ? completion : { plafond: plafonds.compte, simultanees }

type Demandeur = { compte: Compte; emploi: Emploi }

async function engager(outils: Outils, { compte, emploi }: Demandeur, fournisseur: NomFournisseur, prete: DemandePrete) {
  const { plafond, simultanees } = enveloppeDe(outils.reglages, emploi)
  const maintenant = outils.horloge()
  const instant = maintenant.getTime()
  const reservation = await outils.magasin.reserver({
    compte: compte.id,
    emploi,
    jour: maintenant.toISOString().slice(0, LONGUEUR_JOUR),
    fournisseur,
    modele: prete.modele.id,
    montant: prete.montant,
    estimation: prete.estimation,
    plafonds: { global: outils.reglages.plafonds.global, compte: plafond },
    simultanees,
    instant,
    echeance: instant + outils.dureeMaxMs,
  })
  if (!reservation.accordee) {
    if (reservation.motif === "simultanees") throw refusSimultanees()
    if (reservation.motif === "compte" && emploi === "completion") throw refusPlafondCompletion()
    throw new RefusKua(402, "kua_plafond", { motif: reservation.motif })
  }
  return { id: reservation.id, prete, fournisseur }
}

/** Une place perdue bloquerait le compte : si le magasin refuse encore, elle se rouvre à son échéance. */
const libererPlace = ({ magasin }: Outils, id: string) => magasin.liberer(id).catch(() => undefined)

/** Sans usage final, sur le compte comme sur l'ensemble : le maximum, ou l'entrée annoncée et toute la sortie permise si c'est plus. */
function coutInterrompu({ modele, montant, sortie }: DemandePrete, annonce: EntreeJournal["usage"]): number {
  return annonce ? Math.max(montant, coutReel(modele, { ...annonce, sortie })) : montant
}

/**
 * Le montant qui compte. Un coût écrit par le fournisseur ne peut que l'augmenter : plus bas, il est noté sans relâcher le
 * plafond ; plus haut, il compte et se dit. `faitFoi` : il compte même plus bas, sauf nul, qui viderait le plafond de son sens.
 */
function retenir(calcule: number, duFournisseur: number | undefined, faitFoi: boolean): Partial<EntreeJournal> & { coutNanodollars: number } {
  if (duFournisseur === undefined) return { coutNanodollars: calcule }
  return {
    coutNanodollars: faitFoi && duFournisseur > 0 ? duFournisseur : Math.max(calcule, duFournisseur),
    coutFournisseurNanodollars: duFournisseur,
    ...(duFournisseur - calcule > ECART_D_ARRONDI ? { coutAnormal: true } : {}),
  }
}

/** Règle au prix de la table si l'usage final est connu. */
async function regler(
  outils: Outils,
  { id, prete }: Engagement,
  { connu, noter }: Suivi,
  compteur: Compteur | undefined,
  fin: Partial<EntreeJournal>,
): Promise<void> {
  const usageFinal = compteur?.final()
  const interrompue = usageFinal === undefined
  const usage = usageFinal ?? { ...USAGE_NUL }
  const calcule = usageFinal ? coutReel(prete.modele, usageFinal) : coutInterrompu(prete, compteur?.annonce())
  const couts = retenir(calcule, compteur?.coutFournisseur(), outils.coutEcritFaitFoi && !interrompue)
  const entree: EntreeJournal = { ...connu, evenement: "fin", usage, ...couts, interrompue, ...fin }
  try {
    await outils.magasin.regler(id, { usage, cout: couts.coutNanodollars, interrompue })
    noter(entree)
  } catch (erreur) {
    // Le maximum reste compté : la dépense est majorée, jamais oubliée.
    await libererPlace(outils, id)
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

/** Examine chaque événement d'un flux : l'usage est compté, une erreur ou un événement illisible est remplacé. */
function creerExamen(fournisseur: NomFournisseur, compteur: Compteur, { connu }: Suivi): SurEvenement {
  let vus = 0
  return (evenement) => {
    vus += 1
    if (evenement !== ILLISIBLE) compteur.lire(evenement)
    const refus = evenement === ILLISIBLE ? REFUS_ILLISIBLE : lireErreurDeFlux(fournisseur, evenement)
    if (!refus) return undefined
    connu.code = refus.code
    if (refus.motif) connu.cause = refus.motif
    return ecrireErreurDeFlux(FOURNISSEURS[fournisseur].format, refus, vus === 1)
  }
}

function relayerReponse(
  outils: Outils,
  engagement: Engagement,
  suivi: Suivi,
  reponse: Response,
  coupure: AbortController,
  minuterie: ReturnType<typeof setTimeout>,
): Response {
  const type = reponse.headers.get("content-type") ?? "application/json"
  const compteur = creerCompteur(FOURNISSEURS[engagement.fournisseur].format, engagement.prete.cacheLong)
  const enFlux = type.trim().toLowerCase().startsWith("text/event-stream")
  const corps = relayer({
    corps: reponse.body ?? new Blob([]).stream(),
    filtre: enFlux ? creerFiltreSse(creerExamen(engagement.fournisseur, compteur, suivi)) : creerFiltreJson(compteur.lire),
    clore: () => {
      clearTimeout(minuterie)
      return regler(outils, engagement, suivi, compteur, { statut: reponse.status })
    },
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
  const compte = await identifier(outils, requete, cible?.fournisseur)
  suivi.connu.compte = compte.id
  if (estListeModeles(requete.method, adresse)) {
    // Sans clé, le fournisseur ne pourrait que refuser : ses modèles ne sont pas annoncés.
    const servis = outils.ouverts.filter((nom) => outils.reglages.fournisseurs[nom].cle)
    const modeles = annoncerModeles(outils.table, servis, outils.reglages.plafonds)
    suivi.noter({ ...suivi.connu, evenement: "fin", statut: 200 })
    return Response.json({ modeles })
  }
  const appel = cible && trouverAppel(cible.fournisseur, cible.reste, adresse.search)
  if (!cible || !appel || requete.method !== "POST") throw new RefusKua(400, "kua_route", { motif: "chemin" })

  const emploi = lireEmploi(requete.headers)
  if (!emploi) throw new RefusKua(400, "kua_demande", { motif: "emploi" })
  suivi.connu.emploi = emploi

  const { fournisseur } = cible
  const { cle, adresse: base } = outils.reglages.fournisseurs[fournisseur]
  suivi.connu.fournisseur = fournisseur
  if (!outils.ouverts.includes(fournisseur)) throw new RefusKua(424, "kua_fournisseur", { motif: "ferme" })
  if (!cle) throw new RefusKua(424, "kua_fournisseur", { motif: "cle_absente" })
  const prete = await preparer(requete, fournisseur, appel, outils.table, emploi)
  suivi.connu.modele = prete.modele.id
  suivi.connu.champsRetires = prete.champsRetires
  suivi.connu.champsAdaptes = prete.champsAdaptes
  suivi.connu.maximumNanodollars = prete.montant
  suivi.connu.estimationNanodollars = prete.estimation
  if (!estOuvert(prete.modele)) throw new RefusKua(424, "kua_fournisseur", { motif: "ferme" })
  if (!estAbordable(prete.modele, outils.reglages.plafonds)) throw new RefusKua(424, "kua_fournisseur", { motif: "plafond_trop_bas" })

  verifierTaille(outils, prete)
  const coupure = lierCoupure(requete.signal)
  const partir = () => new RefusKua(400, "kua_demande", { motif: "client_parti" })
  if (coupure.signal.aborted) throw partir()
  const engagement = await engager(outils, { compte, emploi }, fournisseur, prete)
  const minuterie = setTimeout(() => coupure.abort(), outils.dureeMaxMs)
  if (typeof minuterie === "object") minuterie.unref() // chez Node : n'empêche pas l'arrêt du serveur
  try {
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
    return relayerReponse(outils, engagement, suivi, reponse, coupure, minuterie)
  } catch (erreur) {
    clearTimeout(minuterie)
    // Un refus a déjà clos la réservation. Une panne imprévue garde le montant et rend la place.
    if (!(erreur instanceof RefusKua)) await libererPlace(outils, engagement.id)
    throw erreur
  }
}

function ouvrirSuivi(journal: Journal, client: AbortSignal): Suivi {
  const debut = performance.now()
  let note = false
  return {
    connu: {},
    noter: (fin) => {
      if (note) return
      note = true
      journal({ ...fin, ...(client.aborted ? { clientParti: true } : {}), dureeMs: Math.round(performance.now() - debut) })
    },
  }
}

/** Journalise et rend un refus, ou une panne imprévue comme passagère. */
function rendreErreur(requete: Request, suivi: Suivi, erreur: unknown): Response {
  const attendu = erreur instanceof RefusKua
  const refus = attendu ? erreur : new RefusKua(503, "kua_passager", { motif: `interne_${codeDe(erreur)}` })
  const { statut, code, motif } = refus
  const cause = motif === undefined ? {} : { cause: motif }
  suivi.noter({ ...suivi.connu, evenement: attendu ? "refus" : "panne", statut, code, ...cause })
  const fournisseur = decouper(new URL(requete.url))?.fournisseur
  return reponseErreur(fournisseur && FOURNISSEURS[fournisseur].format, refus)
}

/** Une réponse de compte porte un jeton, un code ou un lien : aucun intermédiaire ne doit la garder. */
function sansCache(reponse: Response): Response {
  reponse.headers.set("cache-control", "no-store")
  return reponse
}

export function creerPasserelle(dependances: Dependances): (requete: Request) => Promise<Response> {
  const outils: Outils = {
    table: TABLE,
    appeler: (adresse, options) => fetch(adresse, options),
    horloge: () => new Date(),
    ouverts: OUVERTS,
    dureeMaxMs: DUREE_MAX_MS,
    coutEcritFaitFoi: false,
    ...dependances,
  }
  const { connexion, horloge, journal } = outils
  const trouverRoute: TrouverRoute = connexion ? creerConnexion(connexion, horloge, journal) : async () => undefined
  return async (requete) => {
    const suivi = ouvrirSuivi(journal, requete.signal)
    let route: Awaited<ReturnType<TrouverRoute>>
    try {
      route = await trouverRoute(requete)
      return route ? sansCache(await route(suivi)) : await traiter(outils, requete, suivi)
    } catch (erreur) {
      const reponse = rendreErreur(requete, suivi, erreur)
      return route ? sansCache(reponse) : reponse
    }
  }
}
