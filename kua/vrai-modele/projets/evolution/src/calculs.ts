import type { Montants } from "./modele.ts"

const MINUTES_PAR_TRANCHE = 15
const CENTIMES_PAR_TRANCHE = 1500
const TRANCHES_MINIMUM = 2
const PART_REMISE = 10
const PART_TVA = 5

/** Toute tranche commencée est due, et deux au moins dès qu'on travaille. */
const tranches = (minutes: number) => (minutes === 0 ? 0 : Math.max(TRANCHES_MINIMUM, Math.ceil(minutes / MINUTES_PAR_TRANCHE)))

export const mainOeuvreDe = (minutes: number) => tranches(minutes) * CENTIMES_PAR_TRANCHE

/** La durée d'un rendez-vous ; sans main-d'œuvre, on réserve le minimum. */
export const dureeDe = (minutes: number) => (tranches(minutes) || TRANCHES_MINIMUM) * MINUTES_PAR_TRANCHE

export const remiseDe = (mainOeuvre: number) => Math.round(mainOeuvre / PART_REMISE)

/** Les montants d'un devis ou d'une facture. Les pénalités ne portent pas de TVA. */
export function totaux(mainOeuvre: number, totalPieces: number, remise: number, penalites = 0): Montants {
  const taxable = mainOeuvre + totalPieces - remise
  const tva = Math.round(taxable / PART_TVA)
  const ht = taxable + penalites
  return { mainOeuvre, totalPieces, remise, ht, tva, ttc: ht + tva }
}
