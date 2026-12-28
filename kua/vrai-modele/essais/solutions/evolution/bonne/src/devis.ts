import { mainOeuvreDe, remiseDe, tauxDeFidelite, totaux } from "./calculs.ts"
import type { Atelier, Chiffrage, Demande, Devis, Ligne, Role } from "./modele.ts"
import { estVide, exigerEntier, joursEntre, refuser } from "./outils.ts"
import { exiger, exigerBureau } from "./personnes.ts"
import { pieceConnue, reserver } from "./stock.ts"

const REDACTEURS: readonly Role[] = ["gerant", "accueil", "reparateur"]
const JOURS_DE_GARANTIE = 90
const JOURS_DE_VALIDITE = 30
const JOURS_DE_VALIDITE_SOUS_GARANTIE = 7
/** Au-delà, seul le gérant accepte. */
const PLAFOND_ACCUEIL = 30_000

export const devisConnu = (atelier: Atelier, id: string) => atelier.devis.get(id) ?? refuser("INTROUVABLE")

/** Une référence citée deux fois ne fait qu'une ligne. */
function reunir(atelier: Atelier, pieces: Ligne[]): Ligne[] {
  const quantites = new Map<string, number>()
  for (const { reference, quantite } of pieces) {
    pieceConnue(atelier, reference)
    exigerEntier(quantite, 1)
    quantites.set(reference, (quantites.get(reference) ?? 0) + quantite)
  }
  return [...quantites].map(([reference, quantite]) => ({ reference, quantite }))
}

/** Le devis de la réparation d'origine, si la garantie demandée tient. */
function origineDe(atelier: Atelier, { client, appareil, date, garantie }: Demande) {
  if (garantie === undefined) return undefined
  const facture = atelier.factures.get(garantie)
  if (!facture || facture.statut !== "payee" || facture.client !== client) refuser("GARANTIE_REFUSEE")
  const origine = devisConnu(atelier, facture.devis)
  if (origine.appareil !== appareil || joursEntre(facture.date, date) > JOURS_DE_GARANTIE) refuser("GARANTIE_REFUSEE")
  return origine
}

/** Sous garantie, les pièces de la réparation d'origine sont offertes, dans la limite de leur quantité. */
function prixDesPieces(atelier: Atelier, lignes: Ligne[], offertes: Ligne[]) {
  return lignes.reduce((somme, { reference, quantite }) => {
    const gratuites = offertes.find((l) => l.reference === reference)?.quantite ?? 0
    return somme + Math.max(0, quantite - gratuites) * pieceConnue(atelier, reference).prix
  }, 0)
}

function facturesPayees(atelier: Atelier, client: string) {
  return [...atelier.factures.values()].filter((f) => f.client === client && f.statut === "payee").length
}

/** Contrôle la demande et la chiffre aux prix du jour, sans rien changer à l'atelier. */
function chiffrer(atelier: Atelier, demande: Demande): Chiffrage {
  const { client, appareil, date, minutes, pieces = [], garantie } = demande
  if (!atelier.clients.has(client)) refuser("CLIENT_INCONNU")
  if (estVide(appareil)) refuser("APPAREIL_VIDE")
  exigerEntier(minutes, 0)
  const lignes = reunir(atelier, pieces)
  if (minutes === 0 && lignes.length === 0) refuser("DEVIS_VIDE")
  const origine = origineDe(atelier, demande)
  const mainOeuvre = origine ? 0 : mainOeuvreDe(minutes)
  const tauxRemise = tauxDeFidelite(facturesPayees(atelier, client))
  const remise = remiseDe(mainOeuvre, tauxRemise)
  const montants = totaux(mainOeuvre, prixDesPieces(atelier, lignes, origine?.pieces ?? []), remise)
  return { client, appareil, date, minutes, pieces: lignes, garantie, tauxRemise, ...montants }
}

export function creerDevis(atelier: Atelier, par: string, demande: Demande) {
  exiger(atelier, par, REDACTEURS)
  const chiffrage = chiffrer(atelier, demande)
  const devis: Devis = { ...chiffrage, id: `D-${atelier.devis.size + 1}`, penalites: 0, statut: "propose" }
  atelier.devis.set(devis.id, devis)
  return { ...devis }
}

export const devisDe = (atelier: Atelier, id: string) => ({ ...devisConnu(atelier, id) })

/** Un devis encore en attente de réponse, à une date qui ne le précède pas. */
function devisPropose(atelier: Atelier, id: string, date: string) {
  const devis = devisConnu(atelier, id)
  if (devis.statut !== "propose") refuser("STATUT_INVALIDE")
  if (date < devis.date) refuser("DATE_INVALIDE")
  return devis
}

export function accepterDevis(atelier: Atelier, par: string, id: string, date: string) {
  const role = exigerBureau(atelier, par)
  if (role !== "gerant" && (atelier.devis.get(id)?.ttc ?? 0) > PLAFOND_ACCUEIL) refuser("INTERDIT")
  const devis = devisPropose(atelier, id, date)
  const validite = devis.garantie === undefined ? JOURS_DE_VALIDITE : JOURS_DE_VALIDITE_SOUS_GARANTIE
  if (joursEntre(devis.date, date) > validite) refuser("DEVIS_EXPIRE")
  reserver(atelier, devis.pieces)
  devis.statut = "accepte"
  return { ...devis }
}

export function refuserDevis(atelier: Atelier, par: string, id: string, date: string) {
  exigerBureau(atelier, par)
  const devis = devisPropose(atelier, id, date)
  devis.statut = "refuse"
  return { ...devis }
}

/** Le devis garde son numéro et sa garantie ; le reste est rechiffré au jour de la modification. */
export function modifierDevis(atelier: Atelier, par: string, id: string, travail: { minutes: number; pieces: Ligne[] }, date: string) {
  exiger(atelier, par, REDACTEURS)
  const devis = devisPropose(atelier, id, date)
  const { client, appareil, garantie } = devis
  Object.assign(devis, chiffrer(atelier, { client, appareil, garantie, date, minutes: travail.minutes, pieces: travail.pieces }))
  return { ...devis }
}
