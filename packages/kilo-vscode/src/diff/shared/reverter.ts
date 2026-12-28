import type { GitOps } from "../../agent-manager/GitOps"
import { refuser, rendre, retablir, type HoteRefus } from "../../kua/refuser" // kua_change: rien n'est perdu

/**
 * A worktree target: the working directory and the base branch we diff
 * against (usually the tracking branch).
 */
export type DiffTarget = { directory: string; baseBranch: string }

export type DiffStatus = "added" | "deleted" | "modified"
export type StatusResolver = (target: DiffTarget, file: string) => Promise<DiffStatus | undefined>

/**
 * Thin coordinator that wraps local diff status lookup with GitOps revert
 * behavior used by the Changes panel and Agent Manager.
 */
export class WorktreeDiffReverter {
  constructor(
    private readonly git: GitOps,
    private readonly status: StatusResolver,
    private readonly log: (...args: unknown[]) => void,
    private readonly hote?: HoteRefus, // kua_change: fichiers non enregistrés, message et « Annuler »
  ) {}

  /**
   * Look up the diff status for a single file. Used by revert flows to pick
   * the right git strategy (added means delete, modified/deleted means checkout).
   * kua_change: `undefined` on error or when git reports no change: the file is
   * then left alone, a best-effort revert could erase work.
   */
  async fileStatus(target: DiffTarget, file: string): Promise<DiffStatus | undefined> {
    try {
      return await this.status(target, file)
    } catch (err) {
      this.log("Failed to look up file status for revert:", err)
      return undefined
    }
  }

  /**
   * Revert a single file in the worktree. Composes `fileStatus` and `GitOps.revertFile`.
   * Returns a normalized result; callers handle UI/messaging.
   * kua_change: l'état d'avant est d'abord mis de côté, et « Annuler » le remet (src/kua/refuser.ts).
   */
  async revertFile(target: DiffTarget, file: string): Promise<{ ok: boolean; message: string }> {
    // kua_change: start - depuis la racine du dépôt, d'où git nomme les fichiers ; statut illisible, rien n'est touché
    const refus = await retablir({
      ...this.demande(target, file),
      faire: async (directory, item) => {
        const status = await this.fileStatus({ ...target, directory }, item)
        return status && this.git.revertFile(directory, target.baseBranch, item, status)
      },
    })
    return rendre(refus, "base", file, { hote: this.hote, log: this.log })
  }

  /** Un seul morceau, désigné par son texte exact ; `detail` relit les différences du fichier. */
  async revertHunk(
    target: DiffTarget,
    file: string,
    morceau: string,
    detail: (directory: string, file: string) => Promise<{ patch?: string; status?: DiffStatus } | null>,
  ): Promise<{ ok: boolean; message: string }> {
    const refus = await refuser({ ...this.demande(target, file), morceau, lire: detail })
    return rendre(refus, "morceau", file, { hote: this.hote, log: this.log })
  }

  private demande(target: DiffTarget, fichier: string) {
    return { dossier: target.directory, fichier, git: this.git, hote: this.hote, log: this.log }
  }
  // kua_change: end
}
