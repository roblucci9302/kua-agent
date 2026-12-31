// kua_change: module de Kua (carnets Jupyter), côté éditeur, appelé par `services/notebook/`. L'éditeur écrit hors du bac du
// moteur : le fichier jugé là-bas est comparé ici avant de lire, d'écrire et d'enregistrer, et ce que l'utilisateur est en
// train d'écrire n'est jamais enregistré à sa place.
import { writeFile } from "node:fs/promises"
import path from "node:path"
import * as vscode from "vscode"
import { NotebookError, type NotebookPath } from "../services/notebook/path"
import { notebookState } from "../services/notebook/revision"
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

/**
 * Refuse un carnet ouvert dont l'adresse ne mène pas, ou plus, à ce fichier. L'éditeur écrit à l'adresse du carnet ouvert,
 * qui peut être un lien et n'est pas toujours le chemin demandé : suivre l'un ne dit rien de l'autre.
 */
export async function verifierOuvert(
  { uri }: vscode.NotebookDocument,
  { target, relative }: NotebookPath,
  realpath: (chemin: string) => Promise<string>,
) {
  // Une adresse qu'on ne peut pas suivre n'est pas celle du fichier jugé.
  const vrai = await realpath(uri.fsPath).catch(() => "")
  verifierCible(target, { target: vrai, relative })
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

/**
 * Une cellule remplacée par une autre de même sorte garde ses sorties, ses métadonnées et son résumé d'exécution, comme quand
 * l'utilisateur la retouche à la main. À appeler juste avant d'appliquer. Vrai si des sorties sont gardées.
 */
export function garderLesSorties(
  neuve: vscode.NotebookCellData,
  sorte: NotebookCellInput["kind"],
  ancienne: vscode.NotebookCell,
) {
  if ((ancienne.kind === vscode.NotebookCellKind.Code) !== (sorte === "code")) return false
  neuve.outputs = [...ancienne.outputs]
  neuve.metadata = ancienne.metadata
  neuve.executionSummary = ancienne.executionSummary
  return ancienne.outputs.length > 0
}

type Enregistrement = NonNullable<NotebookEditResult["save"]>

/** Les carnets restés non enregistrés du seul fait de l'agent, à cette version : l'utilisateur n'y a rien changé. */
const restes = new WeakMap<vscode.NotebookDocument, number>()

type Deja = "kept_unsaved" | "earlier_unsaved" | undefined
/**
 * Les carnets où l'utilisateur n'a rien changé depuis que Kua les a vus propres, ou laissés par une exécution sans verdict :
 * `cellule` est alors la sienne, qui peut changer encore. Un tel carnet s'enregistre, même modifié.
 */
type Laisse = { cellule: vscode.NotebookCell | undefined; textes: string; deja: Deja }
const laisses = new WeakMap<vscode.NotebookDocument, Laisse>()

/** À la fin d'une exécution sans verdict, si le texte du carnet est resté celui du départ ; `deja` : ce qu'il était avant. */
export function laisser(document: vscode.NotebookDocument, cellule: vscode.NotebookCell | undefined, deja: Deja) {
  if (deja === "kept_unsaved" || document.isClosed) return
  laisses.set(document, { cellule, textes: notebookState(document).revision, deja })
}

/** Un carnet propre : ce qui le modifie ensuite sans passer pour l'utilisateur se voit dans `suivreLeLaisse`. */
export function noterPropre(document: vscode.NotebookDocument) {
  if (!document.isDirty) laisser(document, undefined, undefined)
}

/**
 * À chaque changement d'un carnet. Vient de l'utilisateur : un texte, une cellule ajoutée ou retirée, une sortie ou des
 * métadonnées d'une autre cellule. Pas de lui : les métadonnées du carnet, que son noyau écrit, ni un simple résumé
 * d'exécution, qui ne se voit pas dans le fichier.
 */
export function suivreLeLaisse({ notebook, cellChanges, contentChanges }: vscode.NotebookDocumentChangeEvent) {
  const laisse = laisses.get(notebook)
  if (!laisse) return
  const sien = cellChanges.some(
    ({ cell, document, metadata, outputs }) =>
      document !== undefined || (cell !== laisse.cellule && (metadata !== undefined || outputs !== undefined)),
  )
  if (sien || contentChanges.length > 0) laisses.delete(notebook)
}

/** Dès l'activation : un carnet propre se note propre, et ce qui le change ensuite est suivi. */
export function suivreLesCarnets() {
  const { workspace } = vscode
  workspace.notebookDocuments.forEach(noterPropre)
  return vscode.Disposable.from(
    workspace.onDidOpenNotebookDocument(noterPropre),
    workspace.onDidSaveNotebookDocument(noterPropre),
    workspace.onDidChangeNotebookDocument(suivreLeLaisse),
  )
}

/**
 * L'onglet montre des changements non enregistrés. L'éditeur dit propre un carnet rouvert avec ceux de la dernière fois, jusqu'à
 * son premier enregistrement, même si l'utilisateur y écrit (`notebookEditorModelResolverServiceImpl.ts`, 1.143.1).
 */
function ongletModifie(document: vscode.NotebookDocument) {
  const adresse = document.uri.toString()
  return vscode.window.tabGroups.all.some(({ tabs }) =>
    tabs.some(
      ({ isDirty, input }) =>
        !isDirty && input instanceof vscode.TabInputNotebook && input.uri.toString() === adresse,
    ),
  )
}

/**
 * Pourquoi ce carnet ne sera pas enregistré après le geste de l'agent ; `undefined` : il le sera, l'utilisateur n'y a rien
 * changé. À lire juste avant le geste.
 */
export function dejaModifie(document: vscode.NotebookDocument): Deja {
  const laisse = laisses.get(document)
  const connu = laisse?.textes === notebookState(document).revision
  if (!document.isDirty) {
    if (ongletModifie(document)) return "kept_unsaved"
    if (!connu) noterPropre(document)
    return undefined
  }
  if (laisse && connu) return laisse.deja
  return restes.get(document) === document.version ? "earlier_unsaved" : "kept_unsaved"
}

type Geste = {
  /** Ce que rendait `dejaModifie` avant le geste de l'agent. */
  deja: ReturnType<typeof dejaModifie>
  /** Échoue si le chemin, ou l'adresse du carnet ouvert, ne mène plus au fichier jugé. */
  enPlace: () => Promise<void>
  /** Le texte des cellules est celui que l'agent a laissé. */
  inchange: () => boolean
}

async function tenter(document: vscode.NotebookDocument, { deja, enPlace, inchange }: Geste): Promise<Enregistrement> {
  const rate = (raison: Enregistrement) => (document.isClosed ? "closed" : raison)
  if (deja) return rate(deja)
  try {
    await enPlace()
  } catch {
    return rate("moved")
  }
  if (document.isClosed || !inchange()) return rate("kept_unsaved")
  try {
    return (await document.save()) ? "saved" : rate("failed")
  } catch {
    return rate("failed") // dit à l'agent, qui le dit à l'utilisateur ; la modification reste dans l'éditeur
  }
}

/** Enregistre un carnet que l'agent vient de modifier, s'il n'y avait rien de l'utilisateur dedans ; sinon, dit pourquoi. */
export async function enregistrer(document: vscode.NotebookDocument, geste: Geste): Promise<Enregistrement> {
  const issue = await tenter(document, geste)
  const duSeulAgent = issue === "failed" || issue === "moved" || issue === "earlier_unsaved"
  if (duSeulAgent && geste.inchange()) restes.set(document, document.version)
  if (issue === "saved") noterPropre(document)
  return issue
}
