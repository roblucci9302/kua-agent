import { trouverClient } from "./clients.ts"
import type { Client, Location } from "./types.ts"

export function rappels(clients: readonly Client[], locations: readonly Location[]): string[] {
  return locations
    .filter((l) => !l.rendu)
    .map((l) => {
      const client = trouverClient(clients, l.clientId)
      return `${client.nom} <${client.courriel}> : location ${l.numero} à rendre`
    })
}
