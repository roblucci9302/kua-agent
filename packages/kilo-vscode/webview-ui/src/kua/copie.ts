// kua_change: fichier propre à Kua (« les finitions du panneau »).
// Ce que le panneau fait quand l'extension annonce la copie d'une conversation : il l'ouvre.

interface Vue {
  /** Les onglets de la barre latérale ; absents dans le panneau sans onglets. */
  tabs: { open: (id: string) => void; openAfter: (source: string, id: string) => void } | undefined
  session: { selectSession: (id: string) => void }
  show: () => void
}

export function ouvrirCopie(message: { type?: string; sessionID?: string; forkedFromID?: string }, vue: Vue): void {
  if (message.type !== "sessionForked" || !message.sessionID) return
  if (vue.tabs && message.forkedFromID) vue.tabs.openAfter(message.forkedFromID, message.sessionID)
  if (vue.tabs && !message.forkedFromID) vue.tabs.open(message.sessionID)
  if (!vue.tabs) vue.session.selectSession(message.sessionID)
  vue.show()
}
