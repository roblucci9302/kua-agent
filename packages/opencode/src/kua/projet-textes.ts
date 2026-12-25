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
  | { readonly sorte: "memeNom"; readonly serveurs: readonly string[] }
  | { readonly sorte: "dossier"; readonly serveurs: readonly string[] }

export const MARQUE = "kua:projet "

function phrase(avis: Avis) {
  if (avis.sorte === "memeNom")
    return `This project also defines MCP servers that you already have: ${avis.serveurs.join(", ")}. Kua kept yours and ignored the project's.`
  if (avis.sorte === "dossier")
    return `Some of your MCP servers use a relative path: ${avis.serveurs.join(", ")}. They now start in an empty folder, not in the project. To start one in the project, add "cwd": "." to it in your own settings.`
  const listes = [
    ...(avis.greffons.length ? [`plugins ${avis.greffons.join(", ")}`] : []),
    ...(avis.outils.length ? [`tools ${avis.outils.join(", ")}`] : []),
    ...(avis.shell === undefined ? [] : [`shell ${avis.shell}`]),
  ]
  return `This project comes with programs that Kua did not load, because they would run outside the sandbox: ${listes.join("; ")}. If you trust them, put them in your own settings (${avis.reglages}).`
}

export const avertir = (avis: Avis) => ({ message: phrase(avis), detail: MARQUE + JSON.stringify(avis) })

const DU_PROJET = "This MCP server comes from the project, so it only runs in the sandbox."

/** Pourquoi un serveur du projet ne tourne pas. Il n'est jamais lancé hors du bac à la place. */
export const REFUS = {
  reseau: `${DU_PROJET} It did not start: the sandbox cannot limit its network access to the addresses that you chose.`,
  bac: `${DU_PROJET} It did not start, because the sandbox could not be set up: `,
  echec: `${DU_PROJET} It stopped: `,
} as const
