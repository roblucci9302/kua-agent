// kua_change: mesure provisoire (les outils du dossier personnel dans le bac fermé), retirée à la fin de la branche.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { current, run, type Profile } from "@kilocode/sandbox"
import { ProjectV2 } from "@opencode-ai/core/project"
import { profile } from "@/kilocode/sandbox/policy"
import { fermerLaMaison } from "@/kua/bac"
import { generate } from "../../../kilo-sandbox/src/seatbelt"

const vraie = os.homedir()
const racine = realpathSync.native(process.argv[2] ?? "")
const maison = path.join(racine, "maison")
const projet = path.join(maison, "Projets", "appli")
mkdirSync(projet, { recursive: true })
const cloner = (source: string, cible: string) => {
  if (!existsSync(source)) return console.log("absent :", source)
  mkdirSync(path.dirname(cible), { recursive: true })
  execFileSync("/bin/cp", ["-Rc", source, cible])
}
const node = path.dirname(path.dirname(realpathSync(execFileSync("/usr/bin/which", ["node"], { encoding: "utf8" }).trim())))
cloner(node, path.join(maison, ".nvm/versions/node/v24"))
cloner(node, path.join(maison, "mes-outils/node-24"))
cloner(realpathSync(process.execPath), path.join(maison, ".bun/bin/bun"))
// Sur cette machine, `cargo` et `rustc` sont le même programme, `rustup`, qui choisit selon son nom.
for (const nom of ["cargo", "rustc"]) {
  const trouve = Bun.which(nom)
  if (trouve) cloner(realpathSync(trouve), path.join(maison, ".cargo/bin", nom))
  else console.log("absent :", nom)
}
cloner(path.join(vraie, ".rustup"), path.join(maison, ".rustup"))
mkdirSync(path.join(maison, ".pyenv/versions"), { recursive: true })
const python = Bun.which("python3") ?? "/usr/bin/python3"
console.log("python :", python, realpathSync(python))
execFileSync(python, ["-m", "venv", path.join(maison, ".pyenv/versions/essai")], { stdio: "inherit" })
writeFileSync(path.join(maison, ".npmrc"), "fund=false\n")
execFileSync("git", ["init", "-q"], { cwd: projet })
const lieux = { plateforme: "darwin" as const, client: "vscode", maisons: [maison], caches: path.join(maison, ".cache/kua-bac-caches") }
process.env.HOME = maison
const ici = {
  directory: projet,
  worktree: projet,
  project: { id: ProjectV2.ID.make("mesure"), worktree: projet, vcs: "git" as const, time: { created: 0, updated: 0 }, sandboxes: [] },
}
const ordinaire = profile(ici, "allow", [], [], lieux)
const decrire = async (profil: Profile) => {
  const applique = await Effect.runPromise(run(profil, current))
  if (!applique) throw new Error("aucun bac")
  const { command, args } = generate(applique, { command: "/usr/bin/true", args: [] })
  return { commande: [command, ...args.slice(0, args.indexOf("--"))], ...applique.environment }
}
await Bun.write(
  process.argv[3] ?? "",
  JSON.stringify({ projet, maison, bacs: { ordinaire: await decrire(ordinaire), ferme: await decrire(fermerLaMaison(ordinaire, projet, [])) } }),
)
process.exit(0)
