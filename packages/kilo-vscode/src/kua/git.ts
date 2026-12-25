// kua_change: fichier propre à Kua (M12b-1) : `simple-git`, qui reste dans la racine du projet comme les autres commandes
// git de l'extension (`@opencode-ai/core/kua/racine`). Il retire déjà les variables de git héritées.
import { detourGit } from "@opencode-ai/core/kua/racine"
import { simpleGit, type SimpleGit, type SimpleGitOptions } from "simple-git"

/** Les variables que `simple-git` refuse de recevoir, et retire quand elles sont héritées. */
const GARDEES = /^(git_.*|editor|visual|pager|prefix|ssh_askpass)$/i

export function ouvrirGit(ici: string, options: Partial<SimpleGitOptions> = {}): SimpleGit {
  const detour = detourGit(ici)
  const noms = Object.keys(detour)
  if (noms.length === 0) return simpleGit(ici, options)
  const env = Object.fromEntries(Object.entries(process.env).filter(([nom]) => !GARDEES.test(nom)))
  const permises = [...(options.allowEnvironment ?? []), ...noms]
  return simpleGit(ici, { ...options, allowEnvironment: permises }).env({ ...env, ...detour })
}
