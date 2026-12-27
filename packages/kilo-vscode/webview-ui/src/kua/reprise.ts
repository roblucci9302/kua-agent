// kua_change: fichier propre à Kua (N5a, « Réessayer qui marche »).
// Quand le panneau reprend-il un tour fini sur une erreur du modèle ? Miroir exact de la règle du moteur
// (packages/opencode/src/kua/reprise.ts), que le moteur vérifie à nouveau avant de reprendre : APIError marquée
// réessayable, ou de statut 5xx, que le moteur a réessayée jusqu'à épuisement ; un accès refusé (401 ou 403), passager
// puisqu'une session fermée ramène à l'écran de connexion (M6b). Jamais un 402 (la limite du jour), un
// ProviderAuthError ni une autre 4xx non réessayable ; jamais un tour de mission (/goal), dont la demande n'a aucun
// texte écrit par l'utilisateur.
// Un tour que l'utilisateur a arrêté par un refus sans message ne se reprend jamais, même après Stop : il écrit ce qu'il veut.
// Les deux côtés jouent la même table d'essais (tests/unit/kua/reprise.test.ts et test/kua/reprise.test.ts).
import { formeDuRefus } from "../../../../kilo-ui/src/kua/refus"
import type { Message, Part } from "../types/messages"

const PREMIER_STATUT_SERVEUR = 500
const STATUT_PAIEMENT = 402
const STATUTS_ACCES_REFUSE = [401, 403]

/** Vrai si un outil de ce message de l'assistant porte un refus sans message de l'utilisateur : le tour s'est arrêté là. */
export function arreteParUnRefus(parts: Part[]) {
  return parts.some(
    (part) => part.type === "tool" && part.state.status === "error" && formeDuRefus(part.state.error) === "seul",
  )
}

const statut = (error: Message["error"]) => (error?.name === "APIError" ? error.data?.statusCode : undefined)

/** Vrai si le serveur a refusé l'accès à cette demande : APIError 401 ou 403. */
export function accesRefuse(error: Message["error"]) {
  const status = statut(error)
  return typeof status === "number" && STATUTS_ACCES_REFUSE.includes(status)
}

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
  if (statut(error) === STATUT_PAIEMENT) return false
  if (!panneDuModele(error) && !accesRefuse(error)) return false
  return parts.some((part) => part.type === "text" && !part.synthetic)
}

/** Abandon (règle de Kilo, inchangée), panne épuisée ou accès refusé : le tour fini sur `error` se reprend. Un seul appel dans
 * continuation(), dont la complexité reste celle de Kilo. */
export function repriseApresErreur(error: Message["error"], parts: Part[]) {
  return error?.name === "MessageAbortedError" || repriseApresPanne(error, parts)
}
