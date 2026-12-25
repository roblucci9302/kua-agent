// kua_change: fichier propre à Kua (« les finitions du panneau »).
// Ce que le panneau fait quand l'extension annonce la copie d'une conversation : il l'ouvre, puis, si la copie part d'un
// message, le remet dans la zone de saisie (le moteur coupe avant lui). L'ordre compte : le brouillon rempli est celui de
// la conversation ouverte.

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
