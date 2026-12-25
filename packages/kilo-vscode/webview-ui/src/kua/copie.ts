// kua_change: fichier propre à Kua (« les finitions du panneau »).
// Ce que le panneau fait quand l'extension annonce la copie d'une conversation : il l'ouvre, puis, si la copie part d'un
// message, le remet dans la zone de saisie (le moteur coupe avant lui). L'ordre compte : le brouillon rempli est celui de
// la conversation ouverte.
import { revertPromptState } from "../context/session-utils"
import type { Part } from "../types/messages"

/**
 * Remet dans la zone de saisie ce que portait un message de l'utilisateur : texte, mentions, images, commentaires.
 * Sert au retour en arrière (context/session.tsx) comme à la copie qui part d'un message.
 */
export function remettreMessage(parts: readonly Part[]): void {
  const { text, paths, sessions, images, review, browser } = revertPromptState(parts)
  // Les chemins exacts des pièces jointes évitent de les redeviner dans le texte (un nom avec une espace y serait coupé).
  window.postMessage({ type: "setChatBoxMessage", text, paths, sessions, images, review, browser }, window.origin)
}

interface Vue {
  /** Les onglets de la barre latérale ; absents dans le panneau sans onglets. */
  tabs: { open: (id: string) => void; openAfter: (source: string, id: string) => void } | undefined
  session: { selectSession: (id: string) => void; restorePrompt: (messageID: string) => void }
  show: () => void
}

export function ouvrirCopie(
  message: { type?: string; sessionID?: string; forkedFromID?: string; messageID?: string },
  vue: Vue,
): void {
  if (message.type !== "sessionForked" || !message.sessionID) return
  if (vue.tabs && message.forkedFromID) vue.tabs.openAfter(message.forkedFromID, message.sessionID)
  if (vue.tabs && !message.forkedFromID) vue.tabs.open(message.sessionID)
  if (!vue.tabs) vue.session.selectSession(message.sessionID)
  vue.show()
  if (message.messageID) vue.session.restorePrompt(message.messageID)
}
