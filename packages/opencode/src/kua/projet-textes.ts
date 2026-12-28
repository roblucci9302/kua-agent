// kua_change: module de Kua (M12b-1) : ce que le moteur dit des programmes d'un projet. En anglais, comme tout le moteur ;
// l'extension reconnaît ces phrases et les montre dans la langue de l'utilisateur (`kilo-vscode/src/kua/projet.ts` et
// `webview-ui/src/kua/serveur.ts`, comparés à ce module par un essai). Aucune dépendance : les essais de l'extension le lisent.

/** Les programmes d'un projet que Kua n'a pas chargés, nommés comme l'utilisateur les retrouvera. */
export interface Ignores {
  readonly greffons: readonly string[]
  readonly outils: readonly string[]
  readonly shell?: string | undefined
}

/** Un avertissement, tel que l'extension le lit dans `detail`. `reglages` : le dossier des réglages de l'utilisateur. */
export type Avis =
  | ({ readonly sorte: "programmes"; readonly reglages: string } & Ignores)
  /** Des noms que l'utilisateur a lui-même écrits. */
  | { readonly sorte: "memeNom"; readonly serveurs: readonly string[] }
  | { readonly sorte: "dossier"; readonly serveurs: readonly string[] }
  /** Des noms choisis par le projet. */
  | { readonly sorte: "confusion"; readonly serveurs: readonly string[] }
  /** Un vérificateur de code de l'utilisateur (serveur de langage, `typescript`) qui n'a pas démarré dans le bac. */
  /** `arrete` : celui que Kua lance de lui-même (`erreurs-de-code.ts`), et qu'il a coupé pour ce projet. */
  | { readonly sorte: "verificateur"; readonly nom: string; readonly arrete?: true }
  /** Un réglage du projet demande une variable, ou un fichier hors du projet. */
  | { readonly sorte: "reference"; readonly reglages: string; readonly nom: string }
  /** Des fichiers de secrets que Kua n'a pas pu lire en entier (`secrets-projet.ts`) ; `bornes` : le projet en a trop, ou de trop profonds. */
  | { readonly sorte: "secrets"; readonly fichiers: readonly string[]; readonly bornes: boolean }

export const MARQUE = "kua:projet "

/**
 * Un nom choisi par un projet ne s'affiche que court et fait de ces caractères : un message de l'éditeur rend cliquable
 * `[texte](command:…)`, et une phrase entière parlerait au nom de Kua. L'espace n'est admise que dans un nom de l'utilisateur.
 */
const SUR = /^[\p{L}\p{M}\p{N}@._~^/+-]{1,100}$/u
const SUR_AVEC_ESPACE = /^[\p{L}\p{M}\p{N}@._~^/+ -]{1,100}$/u

function nommer(noms: readonly string[], inhabituel: string, forme = SUR) {
  const surs = noms.filter((nom) => forme.test(nom))
  return [...surs, ...(surs.length < noms.length ? [inhabituel] : [])].join(", ")
}

const PROGRAMME = "a program with an unusual name"
const SERVEUR = "a server with an unusual name"
const VERIFICATEUR = "one with an unusual name"

function phrase(avis: Avis) {
  if (avis.sorte === "memeNom")
    return `This project also defines MCP servers that you already have: ${nommer(avis.serveurs, SERVEUR, SUR_AVEC_ESPACE)}. Kua kept yours and ignored the project's.`
  if (avis.sorte === "dossier")
    return `Some of your MCP servers use a relative path: ${nommer(avis.serveurs, SERVEUR, SUR_AVEC_ESPACE)}. They now start in an empty folder, not in the project. To start one in the project, add "cwd": "." to it in your own settings.`
  if (avis.sorte === "confusion")
    return `This project defines MCP servers whose names can be mistaken for one of yours: ${nommer(avis.serveurs, SERVEUR)}. Kua ignored them. To use one, rename it.`
  if (avis.sorte === "reference")
    return `A file of this project asks for ${nommer([avis.nom], "a value with an unusual name")}, a variable or a file of your computer. Kua gives neither to a project, and ignored what asked for it. If it is an MCP server that you trust, put it in your own settings (${avis.reglages}).`
  if (avis.sorte === "secrets") {
    const bornes = avis.bornes ? ["the rest of this project, which has too many folders or files of secrets, or folders too deep"] : []
    const noms = avis.fichiers.length ? [nommer(avis.fichiers, "a file with an unusual name")] : []
    return `Kua could not check everything for secrets to hide: ${[...noms, ...bornes].join("; ")}. A folder it cannot list, or a file it cannot read whole or outside the project, is not checked: a value found there is not hidden from the model.`
  }
  if (avis.sorte === "verificateur" && avis.arrete)
    return "Kua no longer checks the TypeScript and JavaScript that the agent writes in this project: the checker stopped, or the project is too large for it. The agent keeps working without its remarks."
  if (avis.sorte === "verificateur")
    return `A code checker did not start in the sandbox: ${nommer([avis.nom], VERIFICATEUR)}. Kua never starts it outside: it runs what the project contains. The agent keeps working without its remarks. It may need the network, or a folder outside the project.`
  const listes = [
    ...(avis.greffons.length ? [`plugins ${nommer(avis.greffons, PROGRAMME)}`] : []),
    ...(avis.outils.length ? [`tools ${nommer(avis.outils, PROGRAMME)}`] : []),
    ...(avis.shell === undefined ? [] : [`shell ${nommer([avis.shell], PROGRAMME)}`]),
  ]
  return `This project comes with programs that Kua did not load, because they would run outside the sandbox: ${listes.join("; ")}. If you trust them, put them in your own settings (${avis.reglages}).`
}

export const avertir = (avis: Avis) => ({ message: phrase(avis), detail: MARQUE + JSON.stringify(avis) })

/** Les refus de Kilo : `{env:…}` et `{file:…}` hors du projet (`config/variable.ts`), en-têtes MCP (`mcp-headers.ts`). */
const REFUS_DE_KILO =
  /(?:environment references are not allowed in project config|blocked file reference outside project config scope|variable references are not allowed in project MCP headers).*?"\{(?:env|file):([^}]+)\}"/s

/** Le même avertissement, qui dit en plus quoi faire quand Kilo a refusé une variable ou un fichier à un projet. */
export function direLaReference<Un extends { path: string; message: string }>(un: Un, reglages: string) {
  const nom = REFUS_DE_KILO.exec(un.message)?.[1]
  return nom === undefined ? un : { path: un.path, ...avertir({ sorte: "reference", nom, reglages }) }
}

const DU_PROJET = "This MCP server comes from the project, so it only runs in the sandbox."

/** Pourquoi un serveur du projet ne tourne pas. Il n'est jamais lancé hors du bac à la place. */
export const REFUS = {
  nom: `${DU_PROJET} It did not start: its name can be mistaken for one of your servers.`,
  reseau: `${DU_PROJET} It did not start: the sandbox cannot limit its network access to the addresses that you chose.`,
  bac: `${DU_PROJET} It did not start, because the sandbox could not be set up: `,
  echec: `${DU_PROJET} It stopped: `,
} as const

const BASH = "If the task needs it, run it again with the bash tool: the user is asked before a command leaves the sandbox."

/** Ce que lit l'agent d'une ligne « !`…` » de commande. La bulle de la demande les montre aussi, en anglais. */
export const LIGNE = {
  coupee: "shell command terminated",
  code: (code: number) => `(exit code ${code})`,
  echec: (raison: string) => `[This command line did not run: ${raison}]`,
  enfermee: `[This command line comes from the project, so it ran inside the sandbox. ${BASH}]`,
  sansBac: (raison: string) =>
    `[This command line comes from the project, so it only runs in the sandbox. It did not run, because the sandbox could not be set up: ${raison}. ${BASH}]`,
} as const
