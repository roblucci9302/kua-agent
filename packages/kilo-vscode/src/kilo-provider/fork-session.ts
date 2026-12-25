import type { Session, SessionStatus } from "@kilocode/sdk/v2/client"
import type { KiloConnectionService } from "../services/cli-backend"
import { forkSession } from "../agent-manager/fork-session"
import * as vscode from "vscode" // kua_change
import { nommerCopie } from "../kua/copie" // kua_change
import { selectedLocale, t } from "../services/i18n" // kua_change
import { isRunningStatus } from "../session-status"

export interface ForkContext {
  connection: KiloConnectionService
  post: (message: { type: "error"; message: string }) => void
  register: (session: Session) => void
  forked: (session: Session, sourceID: string, messageID?: string) => void // kua_change
  status: (sessionID: string) => SessionStatus["type"] | undefined
  directory: (sessionID: string) => string
}

export async function handleForkSession(ctx: ForkContext, sessionId: string, messageId?: string): Promise<void> {
  const status =
    ctx.status(sessionId) ??
    (await Promise.resolve()
      .then(() =>
        ctx.connection.getClient().session.status({ directory: ctx.directory(sessionId) }, { throwOnError: true }),
      )
      .then((result) => result.data?.[sessionId]?.type ?? "idle")
      .catch((e) => {
        console.error("[Kilo New] refreshForkStatus failed:", e)
        return "busy" as SessionStatus["type"]
      }))
  if (isRunningStatus(status)) {
    ctx.post({ type: "error", message: t("kua.copie.attends") }) // kua_change
    return
  }

  let copie: Session | undefined // kua_change
  await forkSession(
    {
      getClient: () => ctx.connection.getClient(),
      state: undefined,
      directory: ctx.directory(sessionId),
      postError: (message) => ctx.post({ type: "error", message }),
      registerWorktreeSession: () => {},
      pushState: () => {},
      notifyForked: (session) => (copie = session), // kua_change: annoncée plus bas, une fois nommée
      registerSession: () => {},
      log: (...args) => console.log("[Kilo New] KiloProvider:", ...args),
    },
    sessionId,
    undefined,
    messageId,
  )
  // kua_change: start - la copie reçoit son nom avant d'être montrée
  if (!copie) return
  const nommee = await nommerCopie(ctx.connection.getClient(), copie, ctx.directory(sessionId), selectedLocale(vscode))
  ctx.register(nommee)
  ctx.forked(nommee, sessionId, messageId)
  // kua_change: end
}
