import type { Client } from "./types.ts"

export function chercherClients(clients: readonly Client[], texte: string): Client[] {
  const cherche = texte.trim().toLowerCase()
  if (cherche === "") return []
  return clients.filter((c) => c.nom.toLowerCase().includes(cherche) || c.courriel.toLowerCase().includes(cherche))
}
