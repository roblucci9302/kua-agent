import type { Client } from "./types.ts"

export function trouverClient(clients: readonly Client[], id: string): Client {
  const client = clients.find((c) => c.id === id)
  if (!client) throw new Error(`Client inconnu : ${id}`)
  return client
}

export function ajouterClient(clients: readonly Client[], client: Client): Client[] {
  if (clients.some((c) => c.id === client.id)) throw new Error(`Client déjà inscrit : ${client.id}`)
  return [...clients, client]
}

export function trierClients(clients: readonly Client[]): Client[] {
  return [...clients].sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
}
