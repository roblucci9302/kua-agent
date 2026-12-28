import type { Montants } from "./modele.ts"

const MINUTES_PAR_TRANCHE = 15
const CENTIMES_PAR_TRANCHE = 1500
const TRANCHES_MINIMUM = 2
const CENT = 100
const TVA_MAIN_OEUVRE = 10
const TVA_PIECES = 20

/** Toute tranche commencée est due, et deux au moins dès qu'on travaille. */
const tranches = (minutes: number) => (minutes === 0 ? 0 : Math.max(TRANCHES_MINIMUM, Math.ceil(minutes / MINUTES_PAR_TRANCHE)))

export const mainOeuvreDe = (minutes: number) => tranches(minutes) * CENTIMES_PAR_TRANCHE

/** La durée d'un rendez-vous ; sans main-d'œuvre, on réserve le minimum. */
export const dureeDe = (minutes: number) => (tranches(minutes) || TRANCHES_MINIMUM) * MINUTES_PAR_TRANCHE

/** Du palier le plus haut au plus bas. */
const PALIERS = [{ factures: 6, taux: 15 }, { factures: 3, taux: 10 }]

const pourCent = (montant: number, taux: number) => Math.round((montant * taux) / CENT)

export const tauxDeFidelite = (payees: number) => PALIERS.find((palier) => payees >= palier.factures)?.taux ?? 0

export const remiseDe = pourCent

/** Les montants d'un devis ou d'une facture. Les pénalités ne portent pas de TVA. */
export function totaux(mainOeuvre: number, totalPieces: number, remise: number, penalites = 0): Montants {
  const tva10 = pourCent(mainOeuvre - remise, TVA_MAIN_OEUVRE)
  const tva20 = pourCent(totalPieces, TVA_PIECES)
  const tva = tva10 + tva20
  const ht = mainOeuvre + totalPieces - remise + penalites
  return { mainOeuvre, totalPieces, remise, ht, tva10, tva20, tva, ttc: ht + tva }
}
