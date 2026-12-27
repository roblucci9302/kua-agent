import { cotisationDe } from "./cotisations.ts"
import { dernierJourDuMois } from "./dates.ts"
import { euros } from "./montants.ts"
import type { Adherent } from "./types.ts"

export function factureDe(adherent: Adherent, mois: string): string {
  return `${adherent.nom} : ${euros(cotisationDe(adherent))} à régler avant le ${dernierJourDuMois(mois)}`
}
