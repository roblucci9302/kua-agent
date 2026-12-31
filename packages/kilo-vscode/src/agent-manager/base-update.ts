import type { ProjectContext } from "./project/context"
import type { LifecycleHost } from "./provider-lifecycle"
import type { Worktree } from "./WorktreeStateManager"
import { prompt } from "./orchestration-domain"
import { startSession } from "./mcp-warmup"
import { PLATFORM } from "./constants"
import { injectedMetadata } from "../shared/injected-prompt"
import { isRunningStatus } from "../session-status"
import { messageMiseAJour, RefusMiseAJour, titreMiseAJour } from "../kua/mise-a-jour" // kua_change: textes traduits
import { t } from "../services/i18n" // kua_change

import type { BaseUpdateRequest } from "../../webview-ui/src/types/messages/agent-manager"

type Host = Pick<LifecycleHost, "client" | "metadata" | "register" | "sessions" | "push" | "notify" | "log">
const pending = new WeakSet<Worktree>()

// kua_change: start - la même route confie d'autres gestes à l'agent de la copie (kua/demande-fusion.ts)
export interface Demande {
  consigne: (worktree: Worktree, push: boolean) => string
  metadata: (worktree: Worktree) => Record<string, unknown>
  journal: string
  /** Clés des refus qui nomment le geste (kua/textes-hote.ts). */
  indisponible: string
  ajoutee: string
  echec: string
}

const MISE_A_JOUR: Demande = {
  consigne: baseUpdatePrompt,
  metadata: (worktree) => injectedMetadata(titreMiseAJour(worktree.parentBranch)),
  journal: "Update from base failed:",
  indisponible: "kua.miseAJour.copieIndisponible",
  ajoutee: "kua.miseAJour.ajoutee",
  echec: "kua.miseAJour.echec",
}
// kua_change: end

export function baseUpdatePrompt(worktree: Worktree, push = false): string {
  return [
    `Update the current branch in worktree ${JSON.stringify(worktree.path)} from its saved base branch ${JSON.stringify(worktree.parentBranch)}. Do not use today's project default or the worktree's own upstream.`,
    worktree.remote
      ? `Use the recorded remote ${JSON.stringify(worktree.remote)} and exact base ref ${JSON.stringify(`refs/heads/${worktree.parentBranch}`)}.`
      : `Resolve the upstream of the saved base branch ${JSON.stringify(worktree.parentBranch)} to its remote and exact branch ref. If the base is local-only or cannot be resolved, stop and ask me which source to use. Do not guess a remote or silently use a local branch.`,
    "Check the worktree's current branch and Git status first. Do not switch branches. If HEAD is detached or a merge or rebase is already in progress, stop and ask rather than starting a competing operation.",
    "Fetch the exact remote base, then resolve FETCH_HEAD^{commit} and merge that freshly fetched commit ID. If fetch or ref resolution fails, stop. Never merge a stale tracking ref, switch sources silently, or use git pull.",
    "Do not use the shared stash stack or --autostash to preserve edits. Disable merge.autoStash for the merge. Git's internal temporary merge state is allowed if it does not change the shared stash stack.",
    "Preserve all staged, unstaged, and untracked changes in a verified recovery copy unique to this worktree and this update before changing them. Never restore or remove another worktree's recovery data. If preservation cannot be verified, stop and ask before clearing any edits. You may temporarily clear backed-up edits to merge the base. Resolve conflicts, restore local changes and their staging state, and leave unfinished work uncommitted. Keep pre-existing edits out of the merge commit. Keep the recovery copy until restoration is verified. Do not ask me to choose a preservation method.",
    ...(push
      ? [
          "Resolve conflicts while preserving both branches' intent. If the intended resolution is unclear, stop and ask. Then run relevant tests, lint, and type checks. Keep normal tool permissions and approvals. Do not merge or apply this worktree into the base.",
          "When the merge is clean and checks pass, push this branch so its pull request updates, if it has one. Do not force-push.",
        ]
      : [
          "Resolve conflicts while preserving both branches' intent. If the intended resolution is unclear, stop and ask. Then run relevant tests, lint, and type checks. Keep normal tool permissions and approvals. Do not push, merge a PR, or apply this worktree into the base.",
        ]),
  ].join("\n\n")
}

export async function handleBaseUpdate(
  msg: Omit<BaseUpdateRequest, "type">, // kua_change
  ctx: ProjectContext,
  host: Host,
  push = false,
  demande = MISE_A_JOUR, // kua_change
): Promise<null> {
  const state = ctx.peekState()
  const worktree = state?.getWorktree(msg.worktreeId)
  if (!state || !worktree || (msg.projectId && msg.projectId !== ctx.id)) {
    host.notify(t(demande.indisponible)) // kua_change
    return null
  }
  if (pending.has(worktree)) return null
  pending.add(worktree)
  try {
    const generation = ctx.generation
    const client = host.client()
    const target = await (async () => {
      const statuses = await client.session.status({ directory: worktree.path }, { throwOnError: true })
      const sessions = state.getSessions(worktree.id)
      const selected = msg.sessionId ? state.getSession(msg.sessionId) : undefined
      if (msg.sessionId && selected?.worktreeId !== worktree.id)
        throw new RefusMiseAJour("kua.miseAJour.copieChangee") // kua_change
      const busy = sessions
        .filter((session) => isRunningStatus(statuses.data[session.id]?.type))
        .map((session) => session.id)
      const id = selected?.id ?? sessions.find((session) => busy.includes(session.id))?.id ?? sessions.at(0)?.id
      if (busy.some((item) => item !== id))
        throw new RefusMiseAJour("kua.miseAJour.occupee") // kua_change
      return id
    })()
    const current = () => {
      if (!ctx.isCurrent(generation) || state.getWorktree(worktree.id) !== worktree)
        throw new RefusMiseAJour("kua.miseAJour.disparue") // kua_change
    }
    current()
    const id =
      target ??
      (await (async () => {
        const metadata = await host.metadata(client, worktree.path)
        const { data } = await startSession(
          client,
          worktree.path,
          () => {
            current()
            if (state.getSessions(worktree.id).length)
              throw new RefusMiseAJour(demande.ajoutee) // kua_change
            return client.session.create(
              { directory: worktree.path, platform: PLATFORM, metadata },
              { throwOnError: true },
            )
          },
          host.log,
        )
        current()
        state.addSession(data.id, worktree.id)
        host.register(data.id, worktree.path)
        ctx.invalidateSessions()
        host.push()
        return data.id
      })())
    current()
    if (state.getSession(id)?.worktreeId !== worktree.id) throw new RefusMiseAJour("kua.miseAJour.copieChangee") // kua_change
    host.sessions.registerSessionRoute?.({ projectId: ctx.id, sessionId: id }, worktree.path, generation)
    await prompt({
      client,
      root: ctx.root,
      state,
      sessionID: id,
      text: demande.consigne(worktree, push), // kua_change
      metadata: demande.metadata(worktree), // kua_change
      questions: "dismiss",
      model: msg.model,
      variant: msg.variant,
      agent: msg.agent,
    })
  } catch (err) {
    host.log(demande.journal, err) // kua_change
    host.notify(messageMiseAJour(err, demande.echec)) // kua_change
  } finally {
    pending.delete(worktree)
  }
  return null
}
