import { dernierJourDuMois, jourDe, premierJourDuMois } from "./dates.ts"
import type { Periode } from "./types.ts"

export function periodeDuMois(mois: string): Periode {
  return { debut: premierJourDuMois(mois), fin: dernierJourDuMois(mois) }
}

export function estDans(instant: string, { debut, fin }: Periode): boolean {
  const jour = jourDe(instant)
  return jour >= debut && jour <= fin
}
