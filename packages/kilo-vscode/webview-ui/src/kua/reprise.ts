// kua_change: fichier propre à Kua (N5a, « Réessayer qui marche »).
// Quand le panneau reprend-il un tour fini sur une erreur du modèle ? Miroir exact de la règle du moteur
// (packages/opencode/src/kua/reprise.ts), que le moteur vérifie à nouveau avant de reprendre : APIError marquée
// réessayable, ou de statut 5xx, que le moteur a réessayée jusqu'à épuisement ; jamais une erreur de clé ni une 4xx
// non réessayable ; jamais un tour de mission (/goal), dont la demande n'a aucun texte écrit par l'utilisateur.
// Les deux côtés jouent la même table d'essais (tests/unit/kua/reprise.test.ts et test/kua/reprise.test.ts).
import type { Message, Part } from "../types/messages"

const PREMIER_STATUT_SERVEUR = 500

/** Vrai si `error` est une panne que le moteur sait réessayer : APIError marquée réessayable, ou de statut 5xx.
 * Lue aussi par la carte d'erreur de Kua (kua/erreur.ts) pour dire « Le modèle ne répond pas ». */
export function panneDuModele(error: Message["error"]) {
  if (error?.name !== "APIError") return false
  const status = error.data?.statusCode
  const serveur = typeof status === "number" && status >= PREMIER_STATUT_SERVEUR
  return error.data?.isRetryable === true || serveur
}

/** Vrai si le tour fini sur `error`, en réponse à la demande faite de `parts`, peut être repris. */
export function repriseApresPanne(error: Message["error"], parts: Part[]) {
  if (!panneDuModele(error)) return false
  return parts.some((part) => part.type === "text" && !part.synthetic)
}

/** Abandon (règle de Kilo, inchangée) ou panne épuisée : le tour fini sur `error` se reprend. Un seul appel dans
 * continuation(), dont la complexité reste celle de Kilo. */
export function repriseApresErreur(error: Message["error"], parts: Part[]) {
  return error?.name === "MessageAbortedError" || repriseApresPanne(error, parts)
}
