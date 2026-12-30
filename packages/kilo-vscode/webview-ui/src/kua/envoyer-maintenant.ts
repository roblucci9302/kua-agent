// kua_change: fichier propre à Kua (« Envoyer maintenant »). Le bouton du premier message en attente : quel message le
// porte, et ce qu'il demande à l'extension (src/kua/envoyer-maintenant.ts).
import type { WebviewMessage } from "../types/messages"
import { texteKua } from "./textes"

/** Le tour du premier message en attente, seul à pouvoir partir tout de suite. */
export function premierEnAttente(lignes: readonly { turn: string }[]) {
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
