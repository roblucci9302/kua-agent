import type { SnapshotFileDiff } from "@kilocode/sdk/v2/client"
import type { DiffSource, DiffSourceDescriptor, DiffSourceFetch } from "./types"
import type { GeneratedFiles } from "../shared/git-attributes"
import { toSessionDiffFile } from "./session"
import { normalize } from "@kilocode/kilo-ui/session-diff" // kua_change
import { encoreLa, refuserDansLaDemande, type OutilsRefus } from "../../kua/refuser" // kua_change: refuser ce que la demande a fait

export const TURN_PREFIX = "turn:"

export function turnSourceId(sessionId: string, messageId: string): string {
  return `${TURN_PREFIX}${sessionId}:${messageId}`
}

export function turnDescriptor(sessionId: string, messageId: string): DiffSourceDescriptor {
  return {
    id: turnSourceId(sessionId, messageId),
    type: "turn",
    // Group is irrelevant here because turn sources only open in hide-picker
    // mode; the picker never renders them. Default to "Session" for cohesion.
    group: "Session",
    capabilities: { revert: false, comments: true },
  }
}

/**
 * Fetches the per-turn diffs attached to a user message. The session-level
 * `/session/:id/diff` endpoint ignores `messageID`, so the per-turn view has
 * to read from the message's own `summary.diffs`.
 */
export type TurnDiffFetch = (params: {
  sessionID: string
  messageID: string
  directory?: string
}) => Promise<SnapshotFileDiff[]>

/**
 * Static diff for a single turn (the file changes attributed to one user
 * message). Returns `stopPolling: true` so the controller runs `fetch` once
 * and never schedules a polling tick — a completed turn's snapshot doesn't
 * change.
 */
export function createTurnDiffSource(
  sessionId: string,
  messageId: string,
  fetch: TurnDiffFetch,
  workspaceRoot?: string,
  generated?: GeneratedFiles,
  outils?: OutilsRefus, // kua_change
): DiffSource {
  // kua_change: start - refuser un fichier ou un morceau de cette demande ; ce qui est refusé quitte la page
  const descriptor = turnDescriptor(sessionId, messageId)
  const lire = () => fetch({ sessionID: sessionId, messageID: messageId, directory: workspaceRoot })
  const refus: Partial<DiffSource> =
    outils && workspaceRoot
      ? {
          descriptor: { ...descriptor, capabilities: { ...descriptor.capabilities, revert: true } },
          revert: (fichier, morceau) =>
            refuserDansLaDemande(descriptor.id, {
              ...outils,
              dossier: workspaceRoot,
              fichier,
              morceau,
              lire: async () => {
                const vu = (await lire()).find((file) => file.file === fichier)
                // Une demande ancienne garde les deux textes, sans correctif.
                return vu && { status: vu.status, patch: vu.patch ?? normalize(vu).patch }
              },
            }),
        }
      : {}
  // kua_change: end
  return {
    descriptor,
    ...refus, // kua_change

    async fetch(): Promise<DiffSourceFetch> {
      const raw = encoreLa(descriptor.id, await lire()) // kua_change
      const configured = generated ? await generated(raw.map((file) => file.file ?? "")) : undefined
      return { diffs: raw.map((file) => toSessionDiffFile(file, configured)), stopPolling: true }
    },
  }
}
