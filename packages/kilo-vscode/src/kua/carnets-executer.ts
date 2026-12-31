// kua_change: module de Kua (carnets Jupyter), côté éditeur, appelé par `services/notebook/`. Exécuter une cellule : le noyau
// est prêt avant la carte ; après le clic, rien n'est attendu entre les vérifications et le départ ; et sans verdict du noyau,
// l'issue est inconnue, jamais « réussie ». L'éditeur vise une cellule par son rang, et se rabat sur le carnet actif quand celui
// demandé n'est pas affiché : d'où l'affichage, vérifié, avant de lancer comme avant d'interrompre.
import type { NotebookResult } from "@kilocode/sdk/v2/client"
import * as vscode from "vscode"
import { normalizeOutputs } from "../services/notebook/output"
import { NotebookError } from "../services/notebook/path"
import { cellFingerprint, sameCell } from "../services/notebook/revision"
import type {
  NotebookAdapterDeps,
  NotebookExecuteRequest,
  NotebookExecuteResult,
  NotebookPrepareRequest,
  NotebookPrepareResult,
} from "../services/notebook/types"
import { cibleJugee, dejaModifie, enregistrer } from "./carnets"

const LANCER = "notebook.cell.execute"
const INTERROMPRE = "notebook.cell.cancelExecution"
const LISTER_LES_NOYAUX = "_resolveNotebookKernels"
const CHOISIR_UN_NOYAU = "notebook.selectKernel"
const JUPYTER = "ms-toolsai.jupyter"
/** Sans signe de vie du noyau après ce délai, l'issue est inconnue. */
const DEPART_MS = 60_000
/** La raison que donne le moteur quand l'utilisateur dit « Arrêter » ; un délai ou une fermeture n'interrompent rien. */
const ARRET_DEMANDE = "cancelled"
/** Bornes du protocole (`opencode/src/kilocode/notebook/protocol.ts`). */
const SOURCE_MAX = 200_000
const LANGUE_MAX = 200

const langueDe = ({ document }: vscode.NotebookCell) => document.languageId.slice(0, LANGUE_MAX)

// --- Le pont ----------------------------------------------------------------------------------------------------------

/** Le code que l'utilisateur a accepté ; le SDK généré ne connaît pas ce champ. */
export function codeAccepte(demande: object): Pick<NotebookExecuteRequest, "approved"> {
  if (!("approved" in demande) || typeof demande.approved !== "object" || demande.approved === null) return {}
  const code = demande.approved
  if (!("source" in code) || typeof code.source !== "string") return {}
  if (!("language" in code) || typeof code.language !== "string") return {}
  return { approved: { source: code.source, language: code.language } }
}

/** Une opération que le SDK généré ne connaît pas : préparer une cellule, ou une inconnue, qui n'exécute jamais rien. */
export async function autreOperation(
  adapter: { prepare(demande: NotebookPrepareRequest): Promise<NotebookPrepareResult> },
  demande: object,
  directory: string,
): Promise<NotebookPrepareResult> {
  const lu: Record<string, unknown> = { ...demande }
  const { path, index, expectedRevision } = lu
  const lisible = typeof path === "string" && typeof index === "number" && typeof expectedRevision === "string"
  if (lu.operation !== "prepare" || !lisible)
    throw new NotebookError("unsupported", "Kua does not know this notebook operation. Nothing was run")
  return adapter.prepare({ directory, path, index, expectedRevision, ...cibleJugee(demande) })
}

/** as : le SDK généré, non modifié, ne connaît ni « prepare » ni l'issue inconnue ; le moteur relit la réponse par son schéma. */
export const pourLeMoteur = (rendu: Promise<NotebookPrepareResult | NotebookExecuteResult>) =>
  rendu as unknown as Promise<NotebookResult>

// --- Les cellules en cours --------------------------------------------------------------------------------------------

type Changement = vscode.NotebookDocumentCellChange

/** Vues en attente ou en cours, sans verdict depuis : l'éditeur ne donne pas cet état. */
const enCours = new WeakSet<vscode.NotebookCell>()
/** Leurs sorties viennent d'être vidées : le résumé vide qui suit est ce nettoyage, pas un départ. */
const videes = new WeakSet<vscode.NotebookCell>()

const sansVerdict = ({ success, timing }: vscode.NotebookCellExecutionSummary) =>
  success === undefined && timing?.endTime === undefined

function noterLaCellule({ cell, outputs, executionSummary }: Changement) {
  const videe = videes.delete(cell) || outputs?.length === 0
  if (executionSummary === undefined) {
    if (outputs?.length === 0) videes.add(cell)
    return
  }
  if (!sansVerdict(executionSummary)) enCours.delete(cell)
  else if (!videe) enCours.add(cell)
}

export const noterLesCellules = ({ cellChanges }: vscode.NotebookDocumentChangeEvent) => cellChanges.forEach(noterLaCellule)

/** Suit toutes les cellules dès l'activation : une cellule déjà lancée par l'utilisateur ne se relance pas. */
export const suivreLesCellules = () => vscode.workspace.onDidChangeNotebookDocument(noterLesCellules)

// --- L'éditeur --------------------------------------------------------------------------------------------------------

export interface Editeur {
  /** L'utilisateur fait confiance à ce dossier : sinon l'éditeur le lui demanderait après le clic. */
  confiance(): boolean
  visibles(): readonly vscode.NotebookEditor[]
  montrer(document: vscode.NotebookDocument): Promise<vscode.NotebookEditor>
  extensions(): readonly Pick<vscode.Extension<unknown>, "id" | "isActive" | "packageJSON" | "activate">[]
}

/** La colonne où ce carnet est déjà, au premier plan ou derrière un autre onglet. */
function colonneDe(document: vscode.NotebookDocument) {
  const visible = vscode.window.visibleNotebookEditors.find(({ notebook }) => notebook === document)
  if (visible) return visible.viewColumn
  const adresse = document.uri.toString()
  return vscode.window.tabGroups.all.find(({ tabs }) =>
    tabs.some(({ input }) => input instanceof vscode.TabInputNotebook && input.uri.toString() === adresse),
  )?.viewColumn
}

export const EDITEUR: Editeur = {
  confiance: () => vscode.workspace.isTrusted,
  visibles: () => vscode.window.visibleNotebookEditors,
  montrer: (document) =>
    Promise.resolve(
      vscode.window.showNotebookDocument(document, {
        viewColumn: colonneDe(document),
        preserveFocus: true,
        preview: false,
      }),
    ),
  extensions: () => vscode.extensions.all,
}

/** Ce que l'adaptateur prête à ce module, pour un carnet déjà ouvert et comparé au fichier jugé. */
export interface Outils {
  document: vscode.NotebookDocument
  path: string
  editeur: Editeur
  deps: Pick<NotebookAdapterDeps, "execute" | "change" | "close">
  timeout: number
  /** La révision du carnet, relue à chaque appel. */
  revision(): string
  /** Échoue si le chemin, ou l'adresse du carnet ouvert, ne mène plus au fichier jugé. */
  enPlace(): Promise<void>
  /** Un seul geste à la fois sur ce carnet. */
  verrou<T>(tache: () => Promise<T>): Promise<T>
}

const estVisible = ({ document, editeur }: Outils) => editeur.visibles().some(({ notebook }) => notebook === document)

const plage = (document: vscode.NotebookDocument, rang: number) => ({
  ranges: [{ start: rang, end: rang + 1 }],
  document: document.uri,
})

type Demande = { index: number; expectedRevision: string }

const refuser = (code: string, message: string, { path }: Outils, { index }: Demande) =>
  new NotebookError(code, message, { path, index })

/** La cellule visée, si elle peut s'exécuter là, maintenant ; n'attend rien. */
function celluleAExecuter(outils: Outils, demande: Demande): vscode.NotebookCell {
  const { document, editeur, path } = outils
  const { index } = demande
  const non = (code: string, message: string) => refuser(code, message, outils, demande)
  if (document.isClosed) throw non("closed", "The notebook was closed. Nothing was run")
  const currentRevision = outils.revision()
  if (currentRevision !== demande.expectedRevision)
    throw new NotebookError(
      "stale_revision",
      `The notebook changed since you read it, so nothing was run. Read ${JSON.stringify(path)} again first`,
      { path, index, currentRevision },
    )
  if (!Number.isInteger(index) || index < 0 || index >= document.cellCount)
    throw non("invalid_cell", `Cell index ${index} is out of range`)
  const cellule = document.cellAt(index)
  const source = cellule.document.getText()
  if (cellule.kind !== vscode.NotebookCellKind.Code) throw non("invalid_cell", `Cell ${index} is not a code cell`)
  if (source.trim() === "") throw non("invalid_cell", `Cell ${index} is empty: there is nothing to run`)
  if (source.length > SOURCE_MAX) throw non("invalid_cell", `Cell ${index} is too long to be shown to the user`)
  if (enCours.has(cellule))
    throw non(
      "unsupported",
      `Cell ${index} may already be running or waiting to run, so it was not run again. Ask the user to look at the notebook, or read it again later`,
    )
  if (!editeur.confiance())
    throw non("unsupported", "The user has not trusted this folder in the editor, so no cell can run. Ask the user")
  return cellule
}

// --- Préparer ---------------------------------------------------------------------------------------------------------

type Preparation = {
  noyaux: string[]
  /** À cette version, le carnet n'est modifié que par le choix du noyau : l'utilisateur n'y a rien écrit. */
  propre?: number
}
const preparations = new WeakMap<vscode.NotebookDocument, Preparation>()

/** Comme `dejaModifie`, sans compter le noyau que Kua a fait choisir. */
function dejaEcrit(document: vscode.NotebookDocument) {
  const deja = dejaModifie(document)
  return deja && preparations.get(document)?.propre === document.version ? undefined : deja
}

const AIDE =
  "Tell the user to install the Jupyter and Python extensions in the editor, and Python on this computer, then to open the notebook and choose a kernel. Do not try again on your own"

/** Réveille les extensions qui apportent des noyaux à ce genre de carnet, et les attend. */
async function reveiller({ document, editeur }: Outils) {
  const evenement = `onNotebook:${document.notebookType}`
  const endormies = editeur.extensions().filter(({ isActive, packageJSON }) => {
    const declares: unknown = packageJSON?.activationEvents
    return !isActive && Array.isArray(declares) && declares.includes(evenement)
  })
  // Celle qui ne démarre pas n'apporte pas de noyau : la liste, relue ensuite, le dira.
  await Promise.all(endormies.map((une) => Promise.resolve(une.activate()).catch(() => undefined)))
}

async function lister(outils: Outils, demande: Demande): Promise<string[]> {
  const { document, deps } = outils
  const vise = { viewType: document.notebookType, uri: document.uri }
  const lus = await deps.execute(LISTER_LES_NOYAUX, vise).catch(() => undefined)
  if (!Array.isArray(lus))
    throw refuser("no_kernel", `Kua could not check the kernels of this notebook, so nothing was run. ${AIDE}`, outils, demande)
  return lus.flatMap((un: { id?: unknown } | undefined) => (typeof un?.id === "string" ? [un.id] : []))
}

/** Vrai si un noyau est choisi, déjà ou à l'instant par l'utilisateur ; faux s'il a refermé le choix. */
async function choisir(outils: Outils, demande: Demande, notebookEditor: vscode.NotebookEditor) {
  try {
    return (await outils.deps.execute(CHOISIR_UN_NOYAU, { notebookEditor, skipIfAlreadySelected: true })) === true
  } catch {
    throw refuser("no_kernel", `Kua could not check the kernel of this notebook, so nothing was run. ${AIDE}`, outils, demande)
  }
}

/** Les noyaux de ce carnet, une fois sûr que l'exécution n'en fera pas choisir un après le clic. */
async function reglerLeNoyau(outils: Outils, demande: Demande): Promise<string[]> {
  await reveiller(outils)
  const trouves = await lister(outils, demande)
  if (trouves.length === 1) return trouves
  const jupyter = outils.editeur.extensions().some(({ id }) => id.toLowerCase() === JUPYTER)
  if (trouves.length === 0 && !jupyter)
    throw refuser("no_kernel", `No Jupyter kernel can run this notebook, so nothing was run. ${AIDE}`, outils, demande)

  const affiche = await outils.editeur.montrer(outils.document)
  // La seconde fois ne redemande rien si un noyau est choisi : l'éditeur dit parfois oui sans qu'il y en ait un.
  const choisi = (await choisir(outils, demande, affiche)) && (await choisir(outils, demande, affiche))
  if (!choisi)
    throw refuser(
      "no_kernel",
      "The user closed the list of kernels without choosing one, so nothing was run. Ask the user to choose a kernel in the notebook, with the Jupyter and Python extensions installed. Do not try again on your own",
      outils,
      demande,
    )
  const choisis = await lister(outils, demande)
  if (choisis.length === 0)
    throw refuser("no_kernel", `No Jupyter kernel is ready for this notebook, so nothing was run. ${AIDE}`, outils, demande)
  return choisis
}

/** Avant la carte : la cellule peut s'exécuter, son noyau est prêt, et voici son texte entier. N'exécute rien. */
export async function preparer(outils: Outils, demande: NotebookPrepareRequest): Promise<NotebookPrepareResult> {
  const { document, path } = outils
  celluleAExecuter(outils, demande)
  const deja = dejaEcrit(document)
  const noyaux = await reglerLeNoyau(outils, demande)
  const cellule = celluleAExecuter(outils, demande) // l'utilisateur a pu écrire pendant le choix du noyau
  preparations.set(document, { noyaux, ...(deja === undefined && document.isDirty ? { propre: document.version } : {}) })
  return {
    operation: "prepare",
    path,
    requestPath: demande.path,
    revision: demande.expectedRevision,
    index: demande.index,
    language: langueDe(cellule),
    source: cellule.document.getText(),
    kernel: "ready",
  }
}

// --- Suivre -----------------------------------------------------------------------------------------------------------

type Raison = NonNullable<NotebookExecuteResult["reason"]>
type Issue = { status: "success" | "error" } | { status: "unknown"; reason: Raison }
const inconnue = (reason: Raison): Issue => ({ status: "unknown", reason })

function verdict({ success }: vscode.NotebookCellExecutionSummary): Issue {
  if (success === undefined) return inconnue("no_verdict")
  return { status: success ? "success" : "error" }
}

const memeResume = (
  un: vscode.NotebookCellExecutionSummary | undefined,
  autre: vscode.NotebookCellExecutionSummary,
) =>
  un?.success === autre.success &&
  un?.executionOrder === autre.executionOrder &&
  un?.timing?.startTime === autre.timing?.startTime &&
  un?.timing?.endTime === autre.timing?.endTime

function promesse<T>() {
  const tenu = { tenir: (_valeur: T) => {} }
  const attendue = new Promise<T>((resolve) => (tenu.tenir = resolve))
  return { attendue, tenir: (valeur: T) => tenu.tenir(valeur) }
}

/** Interrompt la cellule là où elle est maintenant ; rien si son carnet n'est pas affiché : un autre serait interrompu. */
function interrompre(outils: Outils, cellule: vscode.NotebookCell) {
  const { document, deps } = outils
  const rang = document.getCells().indexOf(cellule)
  if (document.isClosed || rang < 0 || !estVisible(outils)) return
  void deps.execute(INTERROMPRE, plage(document, rang)).catch(() => undefined) // l'arrêt est déjà rendu à l'agent
}

/** Suit cette cellule jusqu'à son verdict, ou jusqu'à ce qu'il ne puisse plus être connu. À poser juste avant de lancer. */
function suivre(outils: Outils, cellule: vscode.NotebookCell, signal: AbortSignal | undefined, reste: number) {
  const { document, deps } = outils
  const empreinte = cellFingerprint(cellule)
  const etat = { resume: cellule.executionSummary, attentes: 0, parti: false, fini: false }
  const depart = promesse<void>()
  const fin = promesse<Issue | "arretee">()

  const finir = (issue: Issue | "arretee") => {
    if (etat.fini) return
    etat.fini = true
    for (const minuteur of minuteurs) clearTimeout(minuteur)
    for (const ecoute of ecoutes) ecoute.dispose()
    signal?.removeEventListener("abort", arreter)
    depart.tenir()
    fin.tenir(issue)
  }
  const arreter = () => {
    if (signal?.reason === ARRET_DEMANDE) interrompre(outils, cellule)
    finir("arretee")
  }
  const partir = () => {
    etat.parti = true
    depart.tenir()
  }
  const noter = ({ outputs, executionSummary: resume }: Changement) => {
    if (outputs !== undefined) partir()
    if (resume === undefined) return
    if (!sansVerdict(resume)) {
      // Celui d'avant n'est pas le sien : un verdict neuf suit un résumé vidé, ou en diffère.
      if (!memeResume(etat.resume, resume)) finir(verdict(resume))
      return
    }
    etat.resume = resume
    etat.attentes++
    // Le premier résumé vide est la mise en attente, le second le départ.
    if (etat.attentes > 1 || resume.executionOrder !== undefined) partir()
  }

  const ecoutes = [
    deps.change(({ notebook, cellChanges }) => {
      if (notebook !== document || etat.fini) return
      const intacte = document.getCells().includes(cellule) && sameCell(empreinte, cellFingerprint(cellule))
      if (!intacte) return finir(inconnue("changed"))
      for (const change of cellChanges) if (change.cell === cellule) noter(change)
    }),
    deps.close((ferme) => {
      if (ferme === document) finir(inconnue("closed"))
    }),
  ]
  const minuteurs = [
    setTimeout(() => !etat.parti && finir(inconnue("not_started")), Math.min(reste, DEPART_MS)),
    setTimeout(() => finir(inconnue(etat.parti ? "still_running" : "not_started")), reste),
  ]
  signal?.addEventListener("abort", arreter, { once: true })
  return {
    depart: depart.attendue,
    fin: fin.attendue,
    /** L'éditeur a refusé la commande : si rien n'a démarré, il n'y aura pas de verdict. */
    refusee: () => !etat.parti && finir(inconnue("not_started")),
  }
}

// --- Exécuter ---------------------------------------------------------------------------------------------------------

/** Tout ce qui peut attendre d'abord ; puis, sans rien attendre, les dernières vérifications et le départ. */
async function lancer(outils: Outils, demande: NotebookExecuteRequest, echeance: number) {
  const { document, editeur, deps, path } = outils
  const { index, approved, signal } = demande
  const non = (code: string, message: string) => refuser(code, message, outils, demande)
  const verifierLArret = () => {
    if (signal?.aborted) throw non("cancelled", "The user stopped before the cell started. Nothing was run")
  }
  celluleAExecuter(outils, demande)
  const preparation = preparations.get(document)
  if (!preparation || !approved)
    throw non("unsupported", "This cell was not prepared and shown to the user, so nothing was run. Start again")
  verifierLArret()
  await editeur.montrer(document)
  await outils.enPlace()
  const noyaux = await lister(outils, demande)
  if (!preparation.noyaux.every((un) => noyaux.includes(un)))
    throw non("no_kernel", "The Jupyter kernel that was ready is gone, so nothing was run. Ask the user to choose one")

  const cellule = celluleAExecuter(outils, demande)
  if (approved.source !== cellule.document.getText() || approved.language !== langueDe(cellule))
    throw new NotebookError("stale_revision", "The cell is no longer the one that was shown. Nothing was run", {
      path,
      index,
      currentRevision: outils.revision(),
    })
  if (!estVisible(outils))
    throw non("unsupported", "Kua could not show this notebook in the editor, so nothing was run. Ask the user to open it")
  verifierLArret()
  const deja = dejaEcrit(document)
  const suivi = suivre(outils, cellule, signal, Math.max(0, echeance - performance.now()))
  void deps.execute(LANCER, plage(document, index)).catch(suivi.refusee)
  await suivi.depart
  return { cellule, deja, fin: suivi.fin }
}

/** Exécute la cellule préparée, si elle est encore exactement celle que l'utilisateur a acceptée. */
export async function executer(outils: Outils, demande: NotebookExecuteRequest): Promise<NotebookExecuteResult> {
  const { document, path, enPlace } = outils
  const echeance = performance.now() + (demande.timeout ?? outils.timeout)
  // Le verrou se rend au départ : une cellule longue n'empêche pas de modifier le carnet.
  const { cellule, deja, fin } = await outils.verrou(() => lancer(outils, demande, echeance))
  const issue = await fin
  if (issue === "arretee")
    throw refuser("cancelled", "The user stopped this run. The cell may still be running", outils, demande)
  const { outputs, truncated } = normalizeOutputs(cellule.outputs)
  const inchange = () => outils.revision() === demande.expectedRevision
  const save =
    issue.status === "unknown"
      ? undefined
      : await outils.verrou(() => enregistrer(document, { deja, enPlace, inchange }))
  return {
    operation: "execute",
    path,
    requestPath: demande.path,
    revision: outils.revision(),
    index: demande.index,
    ...issue,
    outputs,
    ...(truncated ? { truncated: true } : {}),
    ...(save ? { save } : {}),
  }
}
