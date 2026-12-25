// kua_change: module de Kua (M12b-1) : les commandes git que le moteur lance sans passer par `CrossSpawnSpawner` ni par
// `util/process`. Elles restent dans le dépôt que Kua a lu (`@opencode-ai/core/kua/racine`). Un fichier de Kilo ne change
// que son import ; `test/kua/lanceurs-git.test.ts` refuse tout autre lancement.
import { $ as coquille } from "bun"
import { simpleGit as ouvrir, type SimpleGit } from "simple-git"
import { environnementGit, variablesSimpleGit } from "@opencode-ai/core/kua/racine"

/** Le `$` de Bun, pour une ligne git. */
export const $ = (texte: TemplateStringsArray, ...valeurs: Parameters<typeof coquille>[1][]) => ({
  cwd: (ici: string) => coquille(texte, ...valeurs).env(environnementGit([], ici)).cwd(ici),
})

export function simpleGit(ici: string): SimpleGit {
  const variables = variablesSimpleGit(ici)
  if (!variables) return ouvrir(ici)
  return ouvrir(ici, { allowEnvironment: variables.permises }).env(variables.env)
}

const options = (args: readonly string[], cwd: string) =>
  ({
    cwd,
    env: environnementGit(args, cwd),
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true, // pas de fenêtre de console sous Windows
  }) as const

export const lancerGit = (args: readonly string[], cwd: string) => Bun.spawn(["git", ...args], options(args, cwd))

export const lancerGitSync = (args: readonly string[], cwd: string) => Bun.spawnSync(["git", ...args], options(args, cwd))
