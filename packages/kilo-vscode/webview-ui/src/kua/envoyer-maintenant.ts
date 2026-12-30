// kua_change: fichier propre à Kua (« Envoyer maintenant »). Le bouton du premier message en attente : quel message le
// porte, et ce qu'il demande à l'extension (src/kua/envoyer-maintenant.ts).
import type { WebviewMessage } from "../types/messages"
import { texteKua } from "./textes"

/**
 * Le tour du premier message en attente, seul à pouvoir partir tout de suite. Aucun pendant un résumé demandé à la main
 * (`enCours` : ce que porte le message auquel l'agent répond) : il ne passe pas par la file, et le message part après lui.
 */
export function premierEnAttente(
  lignes: readonly { turn: string }[],
  enCours: readonly { type: string; auto?: boolean }[] = [],
) {
  if (enCours.some((part) => part.type === "compaction" && !part.auto)) return undefined
  return lignes[0]?.turn
}

export function boutonEnvoyer(
  langue: string,
  poster: (message: WebviewMessage) => void,
  message: { id: string; sessionID: string },
) {
  return {
    label: texteKua(langue, "kua.message.envoyerMaintenant") ?? "",
    onClick: () => poster({ type: "kuaEnvoyerMaintenant", sessionID: message.sessionID, messageID: message.id }),
  }
}
