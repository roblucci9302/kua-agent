// kua_change: fichier propre à Kua. « Créer une demande de fusion » : ce que l'agent de la copie de travail reçoit
// (en anglais, comme la mise à jour depuis la base) et les textes que l'utilisateur lit (textes-hote.ts).
import type { Demande } from "../agent-manager/base-update"
import type { Worktree } from "../agent-manager/WorktreeStateManager"
import { t } from "../services/i18n"
import { injectedMetadata } from "../shared/injected-prompt"

export function consigneDemande(worktree: Worktree): string {
  const base = JSON.stringify(worktree.parentBranch)
  return [
    `Create a pull request for the current branch in worktree ${JSON.stringify(worktree.path)}, into its saved base branch ${base}. Do not use today's project default instead.`,
    worktree.remote
      ? `Use the recorded remote ${JSON.stringify(worktree.remote)} and the base branch ${base} on it.`
      : `Resolve the remote from the upstream of the saved base branch ${base}. If it cannot be resolved, stop and ask me. Do not guess a remote.`,
    "First read the Git status and what changed compared with that base (commits and diff). Do not switch branches. If HEAD is detached, a merge or rebase is in progress, or the current branch is the base itself, stop and ask. If there is nothing to propose, say so and stop.",
    "If the remote is not a GitHub server, or `gh` is missing or not signed in, stop and say so in plain words. Never ask for, read, or print a token.",
    "If an open pull request already exists for this branch, do not create another: give its address and stop.",
    "Commit only what belongs to this task. If some changes look unrelated, ask me before including them. Never commit a secret (keys, tokens, passwords, .env files).",
    "Push this branch to that remote. Never force-push. If the push is rejected, stop and explain.",
    "Follow the repository's pull request template if it has one. Write a title and a body that match the change exactly, and say what was verified and what was not.",
    `Write the body to a temporary file outside the repository, then run gh pr create against that remote's repository, with --base set to exactly ${base} and --body-file set to that file. Quote branch names, paths, and the title so that the shell cannot interpret them.`,
    "Keep normal tool permissions and approvals. Do not merge. End with the address of the pull request.",
  ].join("\n\n")
}

export const titreDemandeFusion = (base: string) => t("kua.demandeFusion.titre", { base })

export const DEMANDE_FUSION: Demande = {
  consigne: consigneDemande,
  metadata: (worktree) => injectedMetadata(titreDemandeFusion(worktree.parentBranch)),
  journal: "Create pull request failed:",
  indisponible: "kua.demandeFusion.copieIndisponible",
  ajoutee: "kua.demandeFusion.ajoutee",
  echec: "kua.demandeFusion.echec",
}
