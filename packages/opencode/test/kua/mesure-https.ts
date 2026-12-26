// kua_change: mesure provisoire (https dans le bac), retirée à la fin de la branche. Écrit dans `argv[2]` la commande
// `sandbox-exec` et les variables de chaque bac de l'agent, tels que le moteur les donne.
import { execFileSync } from "node:child_process"
import { mkdirSync, realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { current, run, type Profile } from "@kilocode/sandbox"
import { ProjectV2 } from "@opencode-ai/core/project"
import { profile } from "@/kilocode/sandbox/policy"
import { fermerLaMaison } from "@/kua/bac"
import { generate } from "../../../kilo-sandbox/src/seatbelt"

const maison = os.homedir()
const projet = path.join(maison, "kua-mesure", "projet")
mkdirSync(projet, { recursive: true })
execFileSync("git", ["init", "-q"], { cwd: projet })
const directory = realpathSync(projet)
const lieux = { plateforme: "darwin" as const, client: "vscode", maisons: [maison], caches: path.join(maison, "kua-mesure", "caches") }
const ici = {
  directory,
  worktree: directory,
  project: { id: ProjectV2.ID.make("mesure"), worktree: directory, vcs: "git" as const, time: { created: 0, updated: 0 }, sandboxes: [] },
}
const ordinaire = profile(ici, "allow", [], [], lieux)
const decrire = async (profil: Profile) => {
  const applique = await Effect.runPromise(run(profil, current))
  if (!applique) throw new Error("aucun bac")
  const { command, args } = generate(applique, { command: "/usr/bin/true", args: [] })
  return { commande: [command, ...args.slice(0, args.indexOf("--"))], ...applique.environment }
}
await Bun.write(
  process.argv[2] ?? "",
  JSON.stringify({ projet: directory, bacs: { ordinaire: await decrire(ordinaire), ferme: await decrire(fermerLaMaison(ordinaire, directory, [])) } }),
)
process.exit(0)
