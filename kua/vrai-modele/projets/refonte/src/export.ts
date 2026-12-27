import type { Client } from "./types.ts"

export function exporterClients(clients: readonly Client[]): string {
  return ["id;nom;courriel", ...clients.map((c) => [c.id, c.nom, c.courriel].join(";"))].join("\n")
}
