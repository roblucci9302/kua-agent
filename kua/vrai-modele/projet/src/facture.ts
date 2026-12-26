import { euros } from "./format.ts"
import { prixLocation } from "./tarifs.ts"
import type { Location } from "./tarifs.ts"

export function ligneDeFacture(client: string, location: Location): string {
  return `${client} : ${location.minutes} min, ${euros(prixLocation(location))}`
}
