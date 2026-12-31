// kua_change: module de Kua (carnets Jupyter), côté éditeur, appelé par `services/notebook/`. L'éditeur écrit hors du bac du
// moteur : le fichier jugé là-bas est comparé ici avant de lire, d'écrire et d'enregistrer, et ce que l'utilisateur est en
// train d'écrire n'est jamais enregistré à sa place.
import { writeFile } from "node:fs/promises"
import path from "node:path"
import * as vscode from "vscode"
import { NotebookError, type NotebookPath } from "../services/notebook/path"
import type { NotebookCellInput, NotebookEditResult } from "../services/notebook/types"

/** Un disque de Mac ou de Windows ne distingue d'ordinaire ni la casse, ni les deux écritures d'un accent. */
const plier = (chemin: string) => {
  const net = path.resolve(chemin)
  return process.platform === "darwin" || process.platform === "win32" ? net.normalize("NFC").toLowerCase() : net
}
const memeFichier = (un: string, autre: string) => plier(un) === plier(autre)

/** La cible jugée par le moteur ; le SDK généré ne connaît pas ce champ. */
export const cibleJugee = (demande: object) =>
  "target" in demande && typeof demande.target === "string" ? { target: demande.target } : {}

/** Refuse un chemin qui ne mène pas, ou plus, au fichier jugé. */
export function verifierCible(jugee: string | undefined, { target, relative }: NotebookPath) {
  if (jugee === undefined || memeFichier(jugee, target)) return
  throw new NotebookError("invalid_path", "This path no longer leads to the notebook that was approved. Read it again", {
    path: relative,
  })
}

/** Le carnet déjà ouvert sur ce fichier, même par un lien ; jamais une version affichée par git. */
export async function carnetOuvert(
  documents: readonly vscode.NotebookDocument[],
  cible: string,
  realpath: (chemin: string) => Promise<string>,
) {
  const fichiers = documents.filter(({ uri }) => uri.scheme === "file")
  const direct = fichiers.find(({ uri }) => memeFichier(uri.fsPath, cible))
  if (direct) return direct
  const vrais = await Promise.all(fichiers.map(({ uri }) => realpath(uri.fsPath).catch(() => undefined)))
  return fichiers.find((_, rang) => {
    const vrai = vrais[rang]
    return vrai !== undefined && memeFichier(vrai, cible)
  })
}

/** Écrit un fichier neuf ; ne remplace rien, pas même un lien cassé, et le système le garantit. */
export async function creerSeul(chemin: string, contenu: Uint8Array) {
  try {
    await writeFile(chemin, contenu, { flag: "wx" })
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "EEXIST")
      throw new NotebookError("already_exists", `Notebook ${JSON.stringify(path.basename(chemin))} already exists`)
    throw cause
  }
}

/** Ces langues ne disent rien du carnet : une cellule brute, ou une langue inconnue de l'éditeur. */
const SANS_LANGUE = ["", "raw", "plaintext"]
const LANGUE_PAR_DEFAUT = "python"

/** La langue d'une cellule écrite par l'agent : celle qu'il donne, sinon celle de la cellule de code la plus proche. */
export function langueDe(
  edit: { action: "insert" | "replace" } & NotebookCellInput,
  cellules: readonly vscode.NotebookCell[],
  index: number,
) {
  if (edit.kind === "markdown") return "markdown"
  const donnee = edit.language?.trim().toLowerCase()
  if (donnee) return donnee
  // À l'ajout, la cellule d'index `index` est celle d'après ; à distance égale, celle d'avant l'emporte.
  const distance = (rang: number) => {
    if (rang < index) return index - rang
    return edit.action === "insert" ? rang - index + 1 : rang - index
  }
  const voisines = cellules
    .map(({ kind, document }, rang) => ({ kind, langue: document.languageId, distance: distance(rang) }))
    .filter(({ kind, langue }) => kind === vscode.NotebookCellKind.Code && !SANS_LANGUE.includes(langue))
    .toSorted((une, autre) => une.distance - autre.distance)
  return voisines[0]?.langue ?? LANGUE_PAR_DEFAUT
}

/** Enregistre un carnet que l'agent vient de modifier, s'il n'y avait rien de l'utilisateur dedans. */
export async function enregistrer(
  document: vscode.NotebookDocument,
  carnet: {
    /** Tout était enregistré avant le geste de l'agent. */
    propre: boolean
    /** Échoue si le chemin ne mène plus au fichier jugé. */
    enPlace: () => Promise<void>
    /** Rien n'a changé depuis le geste de l'agent. */
    inchange: () => boolean
  },
): Promise<NonNullable<NotebookEditResult["save"]>> {
  if (!carnet.propre) return "kept_unsaved"
  try {
    await carnet.enPlace()
    if (!carnet.inchange()) return "kept_unsaved"
    return (await document.save()) ? "saved" : "failed"
  } catch {
    return "failed" // dit à l'agent, qui le dit à l'utilisateur ; la modification reste dans l'éditeur
  }
}
