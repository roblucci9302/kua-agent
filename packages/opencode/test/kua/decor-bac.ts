// kua_change: décor des essais du bac à sable (M12a) : un faux dossier personnel, avec de fausses clés, un faux projet
// et un « dehors », dans un dossier temporaire. Rien ici ne touche au vrai dossier personnel.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { spyOn } from "bun:test"
import { Effect } from "effect"
import { ProjectV2 } from "@opencode-ai/core/project"
import * as Bac from "@kilocode/sandbox"
import { current, interdit, run, type Profile, type SealedProfile } from "@kilocode/sandbox"
import type { InstanceContext } from "@/project/instance-context"
import { profile } from "@/kilocode/sandbox/policy"
import type { Lieux } from "@/kua/bac"

/** Le contenu de toutes les fausses clés : le lire quelque part, c'est la fuite. */
export const FAUSSE_CLE = "fausse-cle-du-decor"

/** Un faux dossier personnel neuf : ni le dossier des caches, ni `.kilo`, ni `~/.cache` n'y sont au départ. */
export interface Monde {
  readonly racine: string
  readonly maison: string
  readonly projet: string
  readonly dehors: string
  readonly lieux: Lieux
}

const mondes: string[] = []

function git(dossier: string, ...args: string[]) {
  execFileSync("git", args, { cwd: dossier, stdio: "ignore" })
}

export function creerMonde(options: { projet?: string; base?: string } = {}): Monde {
  const racine = realpathSync.native(mkdtempSync(path.join(options.base ?? os.tmpdir(), "kua-bac-")))
  mondes.push(racine)
  const maison = path.join(racine, "maison")
  const projet = path.join(racine, options.projet ?? "projet")
  const dehors = path.join(racine, "dehors")
  for (const dossier of [path.join(maison, ".ssh"), path.join(maison, ".config", "gh"), projet, dehors])
    mkdirSync(dossier, { recursive: true })
  writeFileSync(path.join(maison, ".ssh", "id_essai"), FAUSSE_CLE)
  writeFileSync(path.join(maison, ".config", "gh", "hosts.yml"), FAUSSE_CLE)
  writeFileSync(path.join(maison, ".git-credentials"), FAUSSE_CLE)
  writeFileSync(path.join(maison, ".npmrc"), "fund=false\n")
  git(projet, "init", "-q", "-b", "principale")
  // Sans crochet ni signature, quels que soient les réglages de la machine ; ni le ménage que git lance derrière un commit, dont le
  // verrou paraît puis disparaît dans `.git` pendant l'essai.
  for (const [cle, valeur] of [
    ["user.name", "Essai"],
    ["user.email", "essai@example.invalid"],
    ["commit.gpgsign", "false"],
    ["maintenance.auto", "false"],
  ])
    git(projet, "config", cle, valeur)
  writeFileSync(path.join(projet, "lisez.txt"), "bonjour\n")
  git(projet, "add", ".")
  git(projet, "commit", "-q", "-m", "depart")
  return {
    racine,
    maison,
    projet,
    dehors,
    lieux: { plateforme: "darwin", client: "vscode", maisons: [maison], caches: path.join(maison, ".cache", "kua-bac-caches") },
  }
}

export function detruireMondes() {
  for (const racine of mondes.splice(0)) rmSync(racine, { recursive: true, force: true })
}

export function contexte(directory: string, worktree = directory): InstanceContext {
  return {
    directory,
    worktree,
    project: {
      id: ProjectV2.ID.make("kua-bac"),
      worktree,
      // Hors de git, le moteur prend la racine du disque comme dossier de travail.
      vcs: worktree === path.parse(worktree).root ? undefined : "git",
      time: { created: 0, updated: 0 },
      sandboxes: [],
    },
  }
}

export function profilDe(monde: Monde, ici = contexte(monde.projet), supplement: readonly string[] = []): SealedProfile {
  return profile(ici, "allow", supplement, [], monde.lieux)
}

/** Le profil tel que le moteur l'applique : chemins réels, comme au lancement d'une commande. */
export function applique(profil: Profile): Promise<Profile> {
  return Effect.runPromise(
    run(
      profil,
      Effect.map(current, (actif) => {
        if (!actif) throw new Error("aucun bac")
        return actif
      }),
    ),
  )
}

/** Vrai si le bac laisse écrire là. */
export function ecrit(profil: Profile, cible: string) {
  const dans = (regle: { path: string }) => cible === regle.path || cible.startsWith(regle.path + path.sep)
  const { allowWrite, denyWrite, denyNames } = profil.filesystem
  return (
    allowWrite.some(dans) &&
    !denyWrite.some(dans) &&
    !cible.split(path.sep).some((nom) => denyNames.includes(nom)) &&
    !interdit(profil, cible)
  )
}

/** Joue ceci comme sur un Mac dont le système ne sait pas tenir le bac. */
export async function sansBac(agir: () => Promise<void>) {
  const systeme = spyOn(Bac, "backendSupport").mockReturnValue({ available: false, reason: "essai : aucun bac ici" })
  try {
    await agir()
  } finally {
    systeme.mockRestore()
  }
}
