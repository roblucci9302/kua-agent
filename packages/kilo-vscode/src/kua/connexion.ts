// kua_change: fichier propre à Kua (N6, « la connexion perdue »).
// Réessayer de la carte de la panne A : répond tout de suite aux attentes réseau du moteur pour cette session
// (network.reply, le point d'entrée de la reprise seule de kilo-provider/network.ts), sans attendre la sonde du
// moteur. Le panneau ne connaît pas l'identifiant de l'attente : il est lu au moteur (network.list). Modèle encore
// injoignable : le tour échoue de nouveau et le moteur ouvre une nouvelle attente.
//
// Puis « Réessayer » de la carte du serveur absent (M4b-2), que la carte redemande aussi toutes les 10 s : `relireModeles`.
import type { KiloClient } from "@kilocode/sdk/v2/client"
import type { SSEPayload } from "../services/cli-backend/sdk-sse-adapter"
import type { AccesDesPanneaux } from "./acces"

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

/** Ce que ce panneau a montré en dernier, et ce qu'il peut relire au moteur. */
export type PanneauDesModeles = {
  fournisseurs: () => unknown
  relireFournisseurs: () => Promise<void>
  relireTout: () => Promise<void>
}

/**
 * Un panneau sans modèle demande de relire la liste. Une fois donnée au moteur, celui-ci prévient tous les panneaux
 * (`global.disposed`) : rien à faire de plus. Moteur déjà pourvu alors que ce panneau demande encore : il a manqué cette
 * annonce, et relit tout. Sinon, il n'est prévenu que si la raison de la panne a changé.
 */
export async function relireModeles(acces: AccesDesPanneaux | undefined, panneau: PanneauDesModeles): Promise<void> {
  if (!acces) return
  if (acces.pleine()) return panneau.relireTout()
  await acces.relire()
  await annoncerPanne(acces, panneau)
}

/** Sans modèle, et pour une autre raison que celle que ce panneau montre : il relit les fournisseurs, qui la portent. */
export async function annoncerPanne(acces: AccesDesPanneaux, panneau: PanneauDesModeles): Promise<void> {
  const montree = (panneau.fournisseurs() as { kuaPanne?: unknown } | null)?.kuaPanne // as : le message `providersLoaded`
  if (!acces.pleine() && acces.etat().kuaPanne !== montree) await panneau.relireFournisseurs()
}

const REFUSE = 401

/**
 * Un tour a fini sur un refus d'accès (M6b). Le fil ne prouve rien : un autre fournisseur, un relais ou un texte forgé peut
 * dire la même chose. L'accès demande donc lui-même à notre serveur, et lui seul peut fermer la session.
 */
export function suivreRefus(acces: AccesDesPanneaux | undefined, evenement: SSEPayload): void {
  if (evenement.type !== "session.error") return
  const { error } = evenement.properties
  if (error?.name === "APIError" && error.data.statusCode === REFUSE) void acces?.verifierSession()
}

/** Le message de la carte du serveur absent, par le rappel donné par KiloProvider. */
export function routerRelireModeles(relire?: () => void): true {
  relire?.()
  return true
}
