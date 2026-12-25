// kua_change: fichier propre à Kua (M12b-1) : `simple-git`, qui reste dans le dépôt que Kua a lu, comme les autres
// commandes git de l'extension (`src/util/process.ts`), et la racine d'un projet, lue sur le disque.
import { environnementGit, lireDepot, variablesSimpleGit } from "@opencode-ai/core/kua/racine"
import { simpleGit, type SimpleGit, type SimpleGitOptions } from "simple-git"

/** `env` : les variables que l'appelant a choisies. À passer ici : `.env()` retirerait celles qui tiennent git. */
export function ouvrirGit(ici: string, options: Partial<SimpleGitOptions> = {}, env?: NodeJS.ProcessEnv): SimpleGit {
  const variables = variablesSimpleGit(ici, env)
  if (!variables) return simpleGit(ici, options)
  const allowEnvironment = [...(options.allowEnvironment ?? []), ...variables.permises]
  return simpleGit(ici, { ...options, allowEnvironment }).env(variables.env)
}

/** Pour un git que l'utilisateur a choisi : `src/util/process.ts` ne reconnaît que ceux qui portent ce nom. */
export const dansLeDepot = <O extends { cwd: string; env?: NodeJS.ProcessEnv | undefined }>(args: string[], options: O) => ({
  ...options,
  env: environnementGit(args, options.cwd, options.env),
})

/** `reponse` de git dit seulement s'il y a un dépôt ; où est sa racine se lit sur le disque. */
export function racineLue(ici: string, reponse: string | undefined) {
  const lecture = lireDepot(ici)
  if (!reponse || lecture.etat === "refus") return undefined
  return lecture.etat === "depot" ? lecture.depot.racine : reponse
}

/** Les dossiers git de cette racine : celui de sa copie de travail, et celui du dépôt entier. */
export function dossiersGit(racine: string) {
  const lecture = lireDepot(racine)
  if (lecture.etat !== "depot") return undefined
  const { git, commun } = lecture.depot
  return { propre: git, commun: commun ?? git }
}
