import { mainOeuvreDe, remiseDe, totaux } from "./calculs.ts"
import { devisConnu } from "./devis.ts"
import type { Atelier, Avoir, Facture } from "./modele.ts"
import { exigerEntier, joursEntre, refuser } from "./outils.ts"
import { exigerBureau, exigerGerant } from "./personnes.ts"

const JOURS_POUR_UN_AVOIR = 60

const factureConnue = (atelier: Atelier, numero: string) => atelier.factures.get(numero) ?? refuser("INTROUVABLE")

/** Un compteur par lettre et par année, sans trou. */
function numeroSuivant(atelier: Atelier, lettre: "F" | "A", date: string) {
  const serie = `${lettre}-${date.slice(0, 4)}`
  const rang = (atelier.series.get(serie) ?? 0) + 1
  atelier.series.set(serie, rang)
  return `${serie}-${String(rang).padStart(3, "0")}`
}

export function facturer(atelier: Atelier, par: string, id: string, date: string) {
  exigerBureau(atelier, par)
  const devis = devisConnu(atelier, id)
  const reparation = atelier.reparations.get(id)
  if (devis.statut !== "termine" || !reparation) refuser("STATUT_INVALIDE")
  if (date < reparation.date || date < atelier.derniereFacture) refuser("DATE_INVALIDE")
  const mainOeuvre = Math.min(mainOeuvreDe(reparation.minutes), devis.mainOeuvre)
  const remise = devis.remise > 0 ? remiseDe(mainOeuvre) : 0
  const montants = totaux(mainOeuvre, devis.totalPieces, remise, devis.penalites)
  const facture: Facture = {
    ...montants,
    numero: numeroSuivant(atelier, "F", date),
    devis: id,
    client: devis.client,
    date,
    penalites: devis.penalites,
    paye: 0,
    reste: montants.ttc,
    statut: montants.ttc === 0 ? "payee" : "emise",
  }
  atelier.factures.set(facture.numero, facture)
  atelier.derniereFacture = date
  devis.statut = "facture"
  return { ...facture }
}

export const factureDe = (atelier: Atelier, numero: string) => ({ ...factureConnue(atelier, numero) })

export function payer(atelier: Atelier, par: string, numero: string, montant: number, _date: string) {
  exigerBureau(atelier, par)
  const facture = factureConnue(atelier, numero)
  if (facture.statut === "annulee") refuser("STATUT_INVALIDE")
  exigerEntier(montant, 1)
  if (montant > facture.reste) refuser("TROP_PAYE")
  facture.paye += montant
  facture.reste -= montant
  if (facture.reste === 0) facture.statut = "payee"
  return { ...facture }
}

export function faireAvoir(atelier: Atelier, par: string, numero: string, date: string) {
  exigerGerant(atelier, par)
  const facture = factureConnue(atelier, numero)
  if (facture.statut === "annulee") refuser("STATUT_INVALIDE")
  if (date < facture.date) refuser("DATE_INVALIDE")
  if (joursEntre(facture.date, date) > JOURS_POUR_UN_AVOIR) refuser("DELAI_DEPASSE")
  facture.statut = "annulee"
  facture.reste = 0
  const avoir: Avoir = { numero: numeroSuivant(atelier, "A", date), facture: numero, date, ttc: -facture.ttc, rembourse: facture.paye }
  atelier.avoirs.set(avoir.numero, avoir)
  return { ...avoir }
}
