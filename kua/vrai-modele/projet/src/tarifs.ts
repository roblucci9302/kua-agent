import type { Modele } from "./velos.ts"

/** Tous les montants sont en centimes. */
type Tarif = { heure: number; maximumParJour: number }

const TARIFS: Record<Modele, Tarif> = {
  ville: { heure: 200, maximumParJour: 900 },
  electrique: { heure: 450, maximumParJour: 1800 },
  cargo: { heure: 600, maximumParJour: 2600 },
}

const MINUTES_OFFERTES = 30
const TRANCHE_MINUTES = 30
const PART_ABONNE = 0.8

export type Location = { modele: Modele; minutes: number; abonne: boolean }

/** Le prix d'une location dans la journée ; une demi-heure commencée est due. */
export function prixLocation({ modele, minutes, abonne }: Location): number {
  const { heure, maximumParJour } = TARIFS[modele]
  const tranches = Math.ceil(Math.max(0, minutes - MINUTES_OFFERTES) / TRANCHE_MINUTES)
  const prix = Math.min((tranches * heure * TRANCHE_MINUTES) / 60, maximumParJour)
  return abonne ? Math.round(prix * PART_ABONNE) : prix
}
