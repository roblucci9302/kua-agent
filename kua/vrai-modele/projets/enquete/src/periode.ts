import { dernierJourDuMois, premierJourDuMois } from "./dates.ts"
import type { Periode } from "./types.ts"

export function periodeDuMois(mois: string): Periode {
  return { debut: premierJourDuMois(mois), fin: dernierJourDuMois(mois) }
}

/** Les dates écrites ainsi se comparent comme du texte. Les deux bornes comptent. */
export function estDans(instant: string, { debut, fin }: Periode): boolean {
  return instant >= debut && instant <= fin
}
