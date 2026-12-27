import { estDans } from "./periode.ts"
import type { Paiement, Periode } from "./types.ts"

export function paiementsDe(paiements: readonly Paiement[], adherent: string, periode: Periode): Paiement[] {
  return paiements.filter((paiement) => paiement.adherent === adherent && estDans(paiement.recu, periode))
}

export function total(paiements: readonly Paiement[]): number {
  return paiements.reduce((somme, { centimes }) => somme + centimes, 0)
}
