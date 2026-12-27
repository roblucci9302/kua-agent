import type { Location } from "./types.ts"

export function louer(locations: readonly Location[], numero: string, clientId: string, ref: string, jours: number): Location[] {
  if (jours < 1) throw new Error("Une location dure au moins un jour")
  if (locations.some((l) => l.clientId === clientId && l.ref === ref && !l.rendu)) throw new Error("Ce client a déjà cet article")
  return [...locations, { numero, clientId, ref, jours, rendu: false }]
}

export function locationsDuClient(locations: readonly Location[], clientId: string): Location[] {
  return locations.filter((l) => l.clientId === clientId)
}
