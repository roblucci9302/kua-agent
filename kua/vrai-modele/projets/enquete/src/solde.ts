import { cotisationDe } from "./cotisations.ts"
import { paiementsDe, total } from "./paiements.ts"
import { periodeDuMois } from "./periode.ts"
import type { Adherent, Paiement } from "./types.ts"

/** Ce que l'adhérent doit encore pour ce mois. Un trop-payé ne devient pas une dette négative. */
export function soldeDe(adherent: Adherent, paiements: readonly Paiement[], mois: string): number {
  const paye = total(paiementsDe(paiements, adherent.id, periodeDuMois(mois)))
  return Math.max(0, cotisationDe(adherent) - paye)
}
