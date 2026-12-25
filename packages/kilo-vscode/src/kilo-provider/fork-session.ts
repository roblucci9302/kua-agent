import type { Session, SessionStatus } from "@kilocode/sdk/v2/client"
import type { KiloConnectionService } from "../services/cli-backend"
import * as vscode from "vscode" // kua_change
import { copierConversation } from "../kua/copie" // kua_change
import { t } from "../services/i18n" // kua_change

export interface ForkContext {
  connection: KiloConnectionService
  post: (message: { type: "error"; message: string }) => void
  register: (session: Session) => void
  forked: (session: Session, sourceID: string, remis?: string) => void // kua_change: un autre message à remettre
  status: (sessionID: string) => SessionStatus["type"] | undefined
  directory: (sessionID: string) => string
}

// kua_change: start - état, coupe, nom et panne : kua/copie.ts, commun à la fenêtre à plusieurs agents
export async function handleForkSession(ctx: ForkContext, sessionId: string, messageId?: string): Promise<void> {
  await copierConversation(
    {
      getClient: () => ctx.connection.getClient(),
      state: undefined,
      directory: ctx.directory(sessionId),
      registerWorktreeSession: () => {},
      pushState: () => {},
      log: (...args) => console.log("[Kilo New] KiloProvider:", ...args),
    },
    {
      sessionID: sessionId,
      messageID: messageId,
      etat: ctx.status(sessionId),
      texte: (cle) => t(cle),
      annoncer: (copie, remis) => {
        ctx.register(copie)
        // Précisé seulement s'il n'est pas le message cliqué, que KiloProvider connaît déjà.
        const autre: [string?] = remis === messageId ? [] : [remis]
        ctx.forked(copie, sessionId, ...autre)
      },
      // Le panneau n'affiche pas ces erreurs : l'avis de l'éditeur les montre.
      dire: (phrase) => {
        ctx.post({ type: "error", message: phrase })
        void vscode.window.showErrorMessage(phrase)
      },
    },
  )
}
// kua_change: end
