// kua_change: fichier propre à Kua (N6, « la connexion perdue »).
// Réessayer de la carte de la panne A : répond tout de suite aux attentes réseau du moteur pour cette session
// (network.reply, le point d'entrée de la reprise seule de kilo-provider/network.ts), sans attendre la sonde du
// moteur. Le panneau ne connaît pas l'identifiant de l'attente : il est lu au moteur (network.list). Modèle encore
// injoignable : le tour échoue de nouveau et le moteur ouvre une nouvelle attente.
import type { KiloClient } from "@kilocode/sdk/v2/client"

/** Répond aux attentes réseau de la session ; rend leur nombre. */
export async function reessayerConnexion(client: KiloClient | null, sessionID: string, directory: string): Promise<number> {
  if (!client) return 0
  const { data } = await client.network.list({ directory })
  const attentes = (data ?? []).filter((attente) => attente.sessionID === sessionID)
  for (const attente of attentes) {
    console.log("[Kua] connexion : Réessayer répond à l'attente", attente.id)
    await client.network.reply({ requestID: attente.id, directory })
  }
  return attentes.length
}

/** Le message Réessayer de la vue : la réponse aux attentes de sa session, par le rappel donné par KiloProvider. */
export function routerReessayerConnexion(message: { sessionID?: unknown }, repondre?: (sessionID: string) => void): true {
  if (typeof message.sessionID === "string") repondre?.(message.sessionID)
  return true
}
