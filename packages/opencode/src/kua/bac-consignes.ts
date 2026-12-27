// kua_change: module de Kua (M12a, « le bac à sable ») : ce que l'agent sait du bac, dit dans la description de ses
// outils. Sans cela il prend un refus pour une panne et cherche un autre chemin.
import { concerne, contexte, type Contexte } from "./bac-defaut"

/** La phrase de Kilo, fausse dans Kua : l'accord git ne sort plus du bac. */
const PHRASE_DE_KILO = /^- When the sandbox is active, read-only Git commands.*$/m

const BAC = `- Commands run in a sandbox (on unless the user turned it off). They can write to the project, \`/tmp\` and the temporary directory only, and they cannot read the user's keys, passwords or browser data (\`~/.ssh\`, \`~/.aws\`, keychains...). \`.git\` and the agent settings (\`.kilo\`, \`kilo.json\`...) are read-only.
- The \`.vscode\` folder at the root of the project is read-only for commands too. To change it, use the file tools (\`write\`, \`edit\` or \`apply_patch\`), never a command nor \`outside_sandbox\`: the user sees the change and decides each time.
- Commands do not get the file change events of macOS. Vite, webpack and other tools built on chokidar or watchpack still reload, within about a second. \`next dev\` stops with Turbopack: use \`next dev --webpack\`. The Tailwind command line needs \`--poll\`. \`node --watch\`, \`tsc --watch\` (TypeScript 7) and tools built on \`@parcel/watcher\` stop or see no change: this is the sandbox, not a bug in the project.
- If the sandbox refuses something ("Operation not permitted"), do not insist or look for a way around it: tell the user what you needed, why, and what they can do themselves.`

/** Ce qui échoue dans le bac, à coup sûr ou presque : la même liste est dans KUA.md. */
export const CAS_CONNUS = [
  "`git init`, `git worktree add`, `git worktree remove`, signed commits",
  "a `git cherry-pick` or `git revert` of several commits, a branch whose name ends in `/head`",
  "Docker",
  "Homebrew",
  "Cargo, Gradle, CocoaPods, `swift build`",
  "Playwright and other tools that start a browser",
  "`node --watch`, `tsc --watch` (TypeScript 7), a tool built on `@parcel/watcher` without a polling option",
]

const SORTIE = `- Always try in the sandbox first. If the sandbox refused the command, or for these known cases (${CAS_CONNUS.join("; ")}), you may run that one command again with \`outside_sandbox\`: the user sees the whole command and your reason, and decides each time. Ask for the smallest command that does the job, never to read keys or passwords, and never again after a refusal.`

const FICHIERS = `- Unless the user accepted a command on screen, it cannot read the user's home folder outside the project (\`~/.npmrc\`, shell profiles, documents...), and it gets no environment variable of the user (tokens...), only \`PATH\`, \`HOME\` and the like. If a command really needs one of these, run that one command again with \`personal_files\` and your reason, not \`outside_sandbox\`: it stays in the sandbox, and the user decides each time.`

const GIT = `- Git commands that change the local repository (\`git add\`, \`git commit\`...) ask the user once each time, then can write to \`.git\` (never to its config or hooks) and stay in the sandbox: do not use \`outside_sandbox\` for them before they fail.
- Git commands that contact a server (\`git push\`, \`git pull\`, \`git fetch\`, \`git clone\`, \`git submodule\`...) and \`gh\` need the user's credentials. The sandbox never gives them the user's credentials, so Kua itself asks the user to run the whole line outside the sandbox: write them plainly, in a command of their own, without anything else on the line.`

const ARRIERE_PLAN = `- A background process never leaves the sandbox. If a server cannot run in it, or cannot see files change, tell the user which command to start in their own terminal.`

export function consignesDuShell(description: string, ici: Pick<Contexte, "plateforme" | "client"> = contexte()) {
  if (!concerne(ici)) return description
  const consignes = `${BAC}\n${FICHIERS}\n${SORTIE}\n${GIT}`
  if (PHRASE_DE_KILO.test(description)) return description.replace(PHRASE_DE_KILO, () => consignes)
  return `${description}\n\n${consignes}`
}

export function consignesDeLArrierePlan(
  description: string,
  ici: Pick<Contexte, "plateforme" | "client"> = contexte(),
) {
  return concerne(ici) ? `${description}\n\nSandbox:\n${BAC}\n${ARRIERE_PLAN}` : description
}
