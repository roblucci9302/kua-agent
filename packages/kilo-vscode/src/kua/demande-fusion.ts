// kua_change: fichier propre à Kua. « Créer une demande de fusion » : ce que l'agent de la copie de travail reçoit
// (en anglais, comme la mise à jour depuis la base) et les textes que l'utilisateur lit (textes-hote.ts).
import type { Demande } from "../agent-manager/base-update"
import type { Worktree } from "../agent-manager/WorktreeStateManager"
import { t } from "../services/i18n"
import { injectedMetadata } from "../shared/injected-prompt"

/** La base enregistrée ; aucune pour une copie ouverte depuis une branche existante, qui y note sa propre branche. */
const baseDe = (worktree: Worktree) => (worktree.parentBranch === worktree.branch ? undefined : worktree.parentBranch)

function viser(worktree: Worktree, base: string | undefined): string[] {
  const debut = `Create a pull request for the current branch in worktree ${JSON.stringify(worktree.path)}`
  if (!base)
    return [
      `${debut}. This worktree was opened from an existing branch, so no base branch was saved: use the default branch of the repository that receives the pull request, and name it in your answer.`,
      worktree.remote
        ? `Use the recorded remote ${JSON.stringify(worktree.remote)}.`
        : "Resolve the remote from the upstream of the current branch, or use the only remote. If there are several and none is recorded, stop and ask me. Do not guess a remote.",
    ]
  const nom = JSON.stringify(base)
  return [
    `${debut}, into its saved base branch ${nom}. Do not use today's project default instead.`,
    worktree.remote
      ? `Use the recorded remote ${JSON.stringify(worktree.remote)} and the base branch ${nom} on it.`
      : `Resolve the remote from the upstream of the saved base branch ${nom}. If it cannot be resolved, stop and ask me. Do not guess a remote.`,
  ]
}

export function consigneDemande(worktree: Worktree): string {
  const base = baseDe(worktree)
  return [
    ...viser(worktree, base),
    "Check whether that repository is a fork (gh repo view --json isFork,parent), or one I cannot push to. If a fork is involved, push the branch to my fork and create the pull request in the original repository, with --repo and --head <fork owner>:<branch>. If it is unclear which one should receive it, stop and ask me which repository.",
    "First read the Git status and what changed compared with that base (commits and diff). Do not switch branches. If HEAD is detached, a merge or rebase is in progress, or the current branch is the base itself, stop and ask. If there is nothing to propose, say so and stop.",
    "If the remote is not a GitHub server, or `gh` is missing or not signed in, stop and say so in plain words. Never ask for, read, or print a token.",
    "If an open pull request already exists for this branch, do not create another: give its address and stop.",
    "Commit only what belongs to this task. If some changes look unrelated, ask me before including them. Never commit a secret (keys, tokens, passwords, .env files).",
    "Push this branch, to that remote or to my fork as decided above. Never force-push. If the push is rejected, stop and explain.",
    "Follow the repository's pull request template if it has one. Write a title and a body that match the change exactly, and say what was verified and what was not.",
    `Write the body to a temporary file outside the repository, then run gh pr create against the repository decided above, with --base set to ${base ? `exactly ${JSON.stringify(base)}` : "that default branch"} and --body-file set to that file. Quote branch names, paths, and the title so that the shell cannot interpret them.`,
    "Keep normal tool permissions and approvals. Do not merge. End with the address of the pull request.",
  ].join("\n\n")
}

export function titreDemandeFusion(worktree: Worktree): string {
  const base = baseDe(worktree)
  return base ? t("kua.demandeFusion.titre", { base }) : t("kua.demandeFusion.titreSansBase")
}

export const DEMANDE_FUSION: Demande = {
  consigne: consigneDemande,
  metadata: (worktree) => injectedMetadata(titreDemandeFusion(worktree)),
  journal: "Create pull request failed:",
  indisponible: "kua.demandeFusion.copieIndisponible",
  ajoutee: "kua.demandeFusion.ajoutee",
  echec: "kua.demandeFusion.echec",
}
