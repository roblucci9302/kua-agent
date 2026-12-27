import { trouverClient } from "./clients.ts"
import { locationsDuClient } from "./locations.ts"
import type { Client, Location } from "./types.ts"

/** Les clients qui louent le plus, les ex æquo dans l'ordre de leur première location. */
export function meilleursClients(clients: readonly Client[], locations: readonly Location[]): { nom: string; nombre: number }[] {
  const ids = [...new Set(locations.map((l) => l.clientId))]
  return ids
    .map((id) => ({ nom: trouverClient(clients, id).nom, nombre: locationsDuClient(locations, id).length }))
    .sort((a, b) => b.nombre - a.nombre)
}
