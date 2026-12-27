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
import { FOURNISSEUR_KUA } from "./modeles"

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
  reglages: () => unknown
  relireFournisseurs: () => Promise<void>
  relireReglages: () => Promise<void>
  relireTout: () => Promise<void>
  /** Redit la dernière liste montrée, ou une liste vide, avec `kuaEchec` et une raison : la carte paraît, et redemande. */
  direPanne: () => void
}

/** La liste dite quand sa lecture a échoué et qu'aucune n'est gardée : comme `providersLoaded` après un échec de Kilo. */
export const SANS_LISTE = {
  type: "providersLoaded",
  providers: {},
  connected: [],
  defaults: {},
  ready: false,
  authMethods: {},
  authStates: {},
  loadFailed: true,
}

/**
 * Un panneau sans modèle demande de relire la liste. Une fois donnée au moteur, celui-ci prévient tous les panneaux
 * (`global.disposed`). Moteur déjà pourvu alors que ce panneau demande encore : il relit tout.
 */
export async function relireModeles(
  acces: AccesDesPanneaux | undefined,
  panneau: PanneauDesModeles,
  tenue: Tenue,
): Promise<void> {
  if (!acces) return
  if (acces.pleine()) return panneau.relireTout()
  await acces.relire()
  await tenue.suivre()
}

/**
 * Ce panneau montre ce que sait l'accès : la même raison de panne ; la liste de Kua si le moteur est pourvu ; et jamais
 * cette liste sans son modèle par défaut, même si l'accès ignore que le moteur l'a prise. La liste vient des fournisseurs,
 * le modèle des réglages : deux lectures, et l'une sans l'autre laisse le composeur sans modèle et sans recours.
 */
function aJour(acces: AccesDesPanneaux, panneau: PanneauDesModeles): boolean {
  const liste = panneau.fournisseurs() as { kuaPanne?: unknown; connected?: string[] } | null // as : le message `providersLoaded`
  if (liste?.kuaPanne !== acces.etat().kuaPanne) return false
  if (!liste?.connected?.includes(FOURNISSEUR_KUA)) return !acces.pleine()
  const reglages = panneau.reglages() as { config?: { model?: unknown } } | null // as : le message `configLoaded`
  return typeof reglages?.config?.model === "string"
}

/**
 * Juge un panneau sur ce qu'il montre, jamais sur les annonces reçues : le moteur peut changer pendant une lecture, une
 * lecture échouer, une annonce se perdre. `suivre` joue une relecture, ou aucune ; quand plus aucune ne tourne, un panneau
 * qui n'est pas à jour relit une fois, et une seule : une lecture qui échoue toujours ne tourne pas en boucle. Le panneau
 * dit alors la panne, et sa carte prend la suite.
 */
export function tenirModeles(acces: () => AccesDesPanneaux | undefined, panneau: PanneauDesModeles) {
  let enCours = 0
  let due = false
  async function jouer(lecture: () => Promise<unknown>): Promise<void> {
    enCours++
    try {
      await lecture()
    } finally {
      enCours--
    }
  }
  async function suivre(lecture?: () => Promise<unknown>): Promise<void> {
    due = true
    if (lecture) await jouer(lecture)
    const source = acces()
    while (source && due && enCours === 0 && !aJour(source, panneau)) {
      due = false
      await jouer(async () => {
        const pourvu = source.pleine()
        await Promise.all([panneau.relireFournisseurs(), pourvu ? panneau.relireReglages() : undefined])
        if (!pourvu && !aJour(source, panneau)) await panneau.relireReglages()
      })
      if (!due && enCours === 0 && !aJour(source, panneau)) panneau.direPanne()
    }
  }
  return { suivre }
}
export type Tenue = ReturnType<typeof tenirModeles>

/** Des lectures qui se croisent : la réponse d'une lecture partie avant celle déjà rendue est périmée. */
export function creerOrdre() {
  let parties = 0
  let rendue = 0
  return () => {
    const rang = ++parties
    return () => {
      if (rang < rendue) return false
      rendue = rang
      return true
    }
  }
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
