// kua_change: module de Kua (M12a, « le bac à sable ») : ce que l'agent sait du bac, dit dans la description de ses
// outils. Sans cela il prend un refus pour une panne et cherche un autre chemin.
import { concerne, contexte, type Contexte } from "./bac-defaut"

/** La phrase de Kilo, fausse dans Kua : l'accord git ne sort plus du bac. */
const PHRASE_DE_KILO = /^- When the sandbox is active, read-only Git commands.*$/m

const BAC = `- Commands run in a sandbox (on unless the user turned it off). They can write to the project, \`/tmp\` and the temporary directory only, and they cannot read the user's keys, passwords or browser data (\`~/.ssh\`, \`~/.aws\`, keychains...). \`.git\` and the agent settings (\`.kilo\`, \`kilo.json\`...) are read-only.
- If the sandbox refuses something ("Operation not permitted"), do not insist or look for a way around it: tell the user what you needed, why, and what they can do themselves.`

const GIT = `- Git commands that change the repository, and any \`gh\` command, ask the user once each time, then can write to \`.git\` (never to its config or hooks). Run \`git push\`, \`git pull\` and \`gh\` in a command of their own: next to other programs, they do not get the user's credentials. A repository with active Git hooks or filters never gets them: ask the user to push.`

/** Ce qui échoue dans le bac. Ébauche : les essais d'abord. */
export const CAS_CONNUS: readonly string[] = []

export function consignesDuShell(description: string, ici: Pick<Contexte, "plateforme" | "client"> = contexte()) {
  if (!concerne(ici)) return description
  const consignes = `${BAC}\n${GIT}`
  if (PHRASE_DE_KILO.test(description)) return description.replace(PHRASE_DE_KILO, () => consignes)
  return `${description}\n\n${consignes}`
}

export function consignesDeLArrierePlan(
  description: string,
  ici: Pick<Contexte, "plateforme" | "client"> = contexte(),
) {
  return concerne(ici) ? `${description}\n\nSandbox:\n${BAC}` : description
}
