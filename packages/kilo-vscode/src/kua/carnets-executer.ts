// kua_change: module de Kua (carnets Jupyter), côté éditeur, appelé par `services/notebook/`. Exécuter une cellule : le noyau
// est prêt avant la carte ; après le clic, rien n'est attendu entre les vérifications et le départ ; et sans verdict du noyau,
// l'issue est inconnue, jamais « réussie ». L'éditeur vise une cellule par son rang, et se rabat sur le carnet actif quand celui
// demandé n'est pas affiché : d'où l'affichage, vérifié, avant de lancer comme avant d'interrompre.
import type { NotebookResult } from "@kilocode/sdk/v2/client"
import * as vscode from "vscode"
import { normalizeOutputs } from "../services/notebook/output"
import { NotebookError } from "../services/notebook/path"
import { cellFingerprint, notebookState, sameCell } from "../services/notebook/revision"
import type {
  NotebookAdapterDeps,
  NotebookExecuteRequest,
  NotebookExecuteResult,
  NotebookPrepareRequest,
  NotebookPrepareResult,
} from "../services/notebook/types"
import { cibleJugee, dejaModifie, enregistrer, laisser, suivreLeLaisse } from "./carnets"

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

/**
 * Une exécution, telle que ses résumés sans verdict la montrent. L'éditeur en envoie un à la mise en attente, un au départ OU
 * à l'abandon, un à une fin sans verdict : ils se comptent. Seuls un numéro ou une sortie prouvent que le noyau l'a exécutée.
 */
type Parcours = { etapes: number; numero?: number; prouve: boolean }
const ETAPE_DEPART = 2
const ETAPE_FIN = 3
const parcoursNeuf = (): Parcours => ({ etapes: 0, prouve: false })

const sansVerdict = ({ success, timing }: vscode.NotebookCellExecutionSummary) =>
  success === undefined && timing?.endTime === undefined

function avancer(parcours: Parcours, { executionOrder }: vscode.NotebookCellExecutionSummary) {
  // Le numéro s'annonce à part, avant ou après le départ : ce n'est pas une étape.
  if (executionOrder === undefined || executionOrder === parcours.numero) return void parcours.etapes++
  parcours.numero = executionOrder
  parcours.prouve = true
}
/** Partie, ou abandonnée si la commande de l'éditeur est finie. */
const partie = ({ etapes, prouve }: Parcours) => prouve || etapes >= ETAPE_DEPART

/** Les cellules en attente ou en cours, sans fin connue : l'éditeur ne donne pas cet état. */
const enCours = new WeakMap<vscode.NotebookCell, Parcours>()
/** Leurs sorties viennent d'être vidées : le résumé vide qui suit est ce nettoyage, pas une étape. */
const videes = new WeakSet<vscode.NotebookCell>()

/** Vrai si la cellule vient de finir avec un verdict. */
function noterLaCellule({ cell, outputs, executionSummary }: Changement): boolean {
  const videe = videes.delete(cell) || outputs?.length === 0
  const parcours = enCours.get(cell)
  if (parcours && outputs?.length && partie(parcours)) parcours.prouve = true
  if (executionSummary === undefined) {
    if (outputs?.length === 0) videes.add(cell)
    return false
  }
  if (!sansVerdict(executionSummary)) {
    enCours.delete(cell)
    return true
  }
  if (videe && executionSummary.executionOrder === undefined) return false
  const suite = parcours ?? parcoursNeuf()
  avancer(suite, executionSummary)
  if (suite.etapes >= ETAPE_FIN) enCours.delete(cell)
  else enCours.set(cell, suite)
  return false
}

export function noterLesCellules(event: vscode.NotebookDocumentChangeEvent) {
  suivreLeLaisse(event)
  const finies = event.cellChanges.map(noterLaCellule)
  if (!finies.includes(true)) return
  // Un noyau n'exécute qu'une cellule à la fois : pendant que celle-ci finissait, une cellule sans preuve ne tournait pas.
  for (const cellule of event.notebook.getCells()) {
    const parcours = enCours.get(cellule)
    if (parcours && !parcours.prouve && partie(parcours)) enCours.delete(cellule)
  }
}

/** Suit toutes les cellules dès l'activation : une cellule déjà lancée par l'utilisateur ne se relance pas. */
export const suivreLesCellules = () => vscode.workspace.onDidChangeNotebookDocument(noterLesCellules)

// --- L'éditeur --------------------------------------------------------------------------------------------------------

export interface Editeur {
  /** L'utilisateur fait confiance à ce dossier : sinon l'éditeur le lui demanderait après le clic. */
  confiance(): boolean
  visibles(): readonly vscode.NotebookEditor[]
  montrer(document: vscode.NotebookDocument): Promise<vscode.NotebookEditor>
  extensions(): readonly Pick<vscode.Extension<unknown>, "id" | "isActive" | "packageJSON" | "activate">[]
  /** Un réglage de l'utilisateur met une cellule en forme au moment de l'exécuter. */
  formate(): boolean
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
  formate: () => vscode.workspace.getConfiguration("notebook").get("formatOnCellExecution") === true,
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

const uneAutreTourne = (document: vscode.NotebookDocument, cellule: vscode.NotebookCell) =>
  document.getCells().some((une) => une !== cellule && enCours.has(une))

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
      `Cell ${index} may already be running or waiting to run, so it was not run again. Ask the user to look at the notebook, or read it again later. If nothing is running there, closing and reopening the notebook clears this`,
    )
  // Derrière elle, la nôtre attendrait, et l'arrêter arrêterait aussi le calcul de l'utilisateur.
  if (uneAutreTourne(document, cellule))
    throw non(
      "unsupported",
      "Another cell of this notebook may be running or waiting to run, so nothing was run. Ask the user, or try again once it has finished. If nothing is running there, closing and reopening the notebook clears this",
    )
  if (!editeur.confiance())
    throw non("unsupported", "The user has not trusted this folder in the editor, so no cell can run. Ask the user")
  return cellule
}

// --- Préparer ---------------------------------------------------------------------------------------------------------

type Preparation = {
  /** Le noyau choisi pour ce carnet, `<extension>/<nom>`. */
  noyau: string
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

type Choix = { id: string; extension: string } | { skipIfAlreadySelected: true }

/** Vrai si l'éditeur dit oui ; avec un `id`, il n'ouvre jamais sa liste. */
async function choisir(outils: Outils, demande: Demande, notebookEditor: vscode.NotebookEditor, choix: Choix) {
  try {
    return (await outils.deps.execute(CHOISIR_UN_NOYAU, { notebookEditor, ...choix })) === true
  } catch {
    throw refuser("no_kernel", `Kua could not check the kernel of this notebook, so nothing was run. ${AIDE}`, outils, demande)
  }
}

const extensionDe = (noyau: string) => noyau.slice(0, noyau.indexOf("/"))

/**
 * Vrai si ce noyau est celui du carnet ; ne change rien. L'éditeur choisit un noyau par son nom court, mais compare d'abord
 * l'`id` reçu au nom entier de celui qui est choisi : le nom entier dit donc oui pour celui-là, et ne trouve sinon personne.
 */
const estChoisi = (outils: Outils, demande: Demande, notebookEditor: vscode.NotebookEditor, noyau: string) =>
  choisir(outils, demande, notebookEditor, { id: noyau, extension: extensionDe(noyau) })

/** Celui des noyaux de ce carnet qui est choisi. */
async function leChoisi(outils: Outils, demande: Demande, affiche: vscode.NotebookEditor): Promise<string | undefined> {
  for (const noyau of await lister(outils, demande))
    if (await estChoisi(outils, demande, affiche, noyau)) return noyau
  return undefined
}

/** Le noyau de ce carnet, une fois choisi : sans choix fait avant la carte, l'éditeur pourrait en demander un après le clic. */
async function reglerLeNoyau(outils: Outils, demande: Demande): Promise<string> {
  await reveiller(outils)
  const trouves = await lister(outils, demande)
  const jupyter = outils.editeur.extensions().some(({ id }) => id.toLowerCase() === JUPYTER)
  if (trouves.length === 0 && !jupyter)
    throw refuser("no_kernel", `No Jupyter kernel can run this notebook, so nothing was run. ${AIDE}`, outils, demande)

  const affiche = await outils.editeur.montrer(outils.document)
  const [seul, autre] = trouves
  if (seul !== undefined && autre === undefined && !(await estChoisi(outils, demande, affiche, seul))) {
    const extension = extensionDe(seul)
    await choisir(outils, demande, affiche, { id: seul.slice(extension.length + 1), extension })
  } else await choisir(outils, demande, affiche, { skipIfAlreadySelected: true })
  // Relu : l'éditeur dit parfois oui sans qu'un noyau soit choisi, par exemple après l'installation d'une extension.
  const choisi = await leChoisi(outils, demande, affiche)
  if (choisi === undefined)
    throw refuser(
      "no_kernel",
      "No kernel was chosen for this notebook, so nothing was run. Ask the user to choose a kernel in the notebook, with the Jupyter and Python extensions installed. Do not try again on your own",
      outils,
      demande,
    )
  return choisi
}

/** Avant la carte : la cellule peut s'exécuter, son noyau est prêt, et voici son texte entier. N'exécute rien. */
export async function preparer(outils: Outils, demande: NotebookPrepareRequest): Promise<NotebookPrepareResult> {
  const { document, path } = outils
  celluleAExecuter(outils, demande)
  const deja = dejaEcrit(document)
  const noyau = await reglerLeNoyau(outils, demande)
  const cellule = celluleAExecuter(outils, demande) // l'utilisateur a pu écrire pendant le choix du noyau
  preparations.set(document, { noyau,...(deja === undefined && document.isDirty ? { propre: document.version } : {}) })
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

/**
 * Interrompt la cellule là où elle est maintenant ; rien si son carnet n'est pas affiché : un autre serait interrompu. Le
 * noyau entier s'interrompt : `suivre` ne l'appelle pas quand la nôtre attend derrière celle de l'utilisateur.
 */
function interrompre(outils: Outils, cellule: vscode.NotebookCell) {
  const { document, deps } = outils
  const rang = document.getCells().indexOf(cellule)
  if (document.isClosed || rang < 0 || !estVisible(outils)) return
  void deps.execute(INTERROMPRE, plage(document, rang)).catch(() => undefined) // l'arrêt est déjà rendu à l'agent
}

/** Suit cette cellule jusqu'à son verdict, ou jusqu'à ce qu'il ne puisse plus être connu. À poser juste avant de lancer. */
function suivre(outils: Outils, cellule: vscode.NotebookCell, signal: AbortSignal | undefined, reste: number) {
  const { document, deps, editeur } = outils
  /** Le texte de chaque cellule, tel que l'exécution doit le laisser. */
  const attendu = notebookState(document).cells
  const rang = document.getCells().indexOf(cellule)
  const parcours = parcoursNeuf()
  const etat = { resume: cellule.executionSummary, videe: false, formatee: false, fini: false }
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
    const libre = partie(parcours) || !uneAutreTourne(document, cellule)
    if (signal?.reason === ARRET_DEMANDE && libre) interrompre(outils, cellule)
    finir("arretee")
  }
  const noter = ({ outputs, executionSummary: resume }: Changement) => {
    const videe = etat.videe || outputs?.length === 0
    etat.videe = resume === undefined && outputs?.length === 0
    if (outputs?.length && partie(parcours)) parcours.prouve = true
    // Un résumé vide juste après des sorties vidées : l'utilisateur les efface, comme dans `noterLaCellule`.
    if (resume === undefined || (videe && sansVerdict(resume) && resume.executionOrder === undefined)) return
    if (!sansVerdict(resume)) {
      // Celui d'avant n'est pas le sien : un verdict neuf suit un résumé vidé, ou en diffère.
      if (!memeResume(etat.resume, resume)) finir(verdict(resume))
      return
    }
    etat.resume = resume
    avancer(parcours, resume)
    if (parcours.etapes >= ETAPE_FIN) finir(inconnue("no_verdict"))
    else if (partie(parcours)) depart.tenir()
  }
  /** La cellule est encore là, avec son texte, ou avec celui qu'un réglage de l'utilisateur vient de mettre en forme. */
  const intacte = () => {
    if (!document.getCells().includes(cellule)) return false
    const texte = cellFingerprint(cellule)
    if (sameCell(attendu[rang], texte)) return true
    if (partie(parcours) || !editeur.formate()) return false
    attendu[rang] = texte
    etat.formatee = true
    return true
  }

  const ecoutes = [
    deps.change(({ notebook, cellChanges }) => {
      if (notebook !== document || etat.fini) return
      if (!intacte()) return finir(inconnue("changed"))
      for (const change of cellChanges) if (change.cell === cellule) noter(change)
    }),
    deps.close((ferme) => {
      if (ferme === document) finir(inconnue("closed"))
    }),
  ]
  const minuteurs = [
    setTimeout(() => !partie(parcours) && finir(inconnue("not_started")), Math.min(reste, DEPART_MS)),
    setTimeout(() => finir(inconnue(partie(parcours) ? "still_running" : "not_started")), reste),
  ]
  signal?.addEventListener("abort", arreter, { once: true })
  return {
    depart: depart.attendue,
    fin: fin.attendue,
    /**
     * La commande de l'éditeur est finie, ou refusée : le noyau a rendu la main. Sans preuve qu'il ait exécuté la cellule, il
     * l'a abandonnée ; elle n'est alors plus en cours, même si l'agent n'attend plus.
     */
    rendue: () => {
      if (!enCours.get(cellule)?.prouve) enCours.delete(cellule)
      if (!parcours.prouve) finir(inconnue("abandoned"))
    },
    formatee: () => etat.formatee,
    /** Le texte du carnet est celui que l'exécution devait laisser : l'utilisateur n'y a rien écrit. */
    inchange: () => {
      const { cells } = notebookState(document)
      return cells.length === attendu.length && cells.every((texte, ici) => texte === attendu[ici])
    },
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
  const affiche = await editeur.montrer(document)
  await outils.enPlace()
  if (!(await estChoisi(outils, demande, affiche, preparation.noyau)))
    throw non(
      "no_kernel",
      "The Jupyter kernel of this notebook changed or is gone since the user was asked, so nothing was run. Start again, or ask the user to choose a kernel",
    )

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
  void deps.execute(LANCER, plage(document, index)).then(suivi.rendue, suivi.rendue)
  await suivi.depart
  return { cellule, deja, suivi }
}

/** Exécute la cellule préparée, si elle est encore exactement celle que l'utilisateur a acceptée. */
export async function executer(outils: Outils, demande: NotebookExecuteRequest): Promise<NotebookExecuteResult> {
  const { document, path, enPlace } = outils
  const echeance = performance.now() + (demande.timeout ?? outils.timeout)
  // Le verrou se rend au départ : une cellule longue n'empêche pas de modifier le carnet.
  const { cellule, deja, suivi } = await outils.verrou(() => lancer(outils, demande, echeance))
  const { inchange } = suivi
  const issue = await suivi.fin
  // La cellule peut tourner encore : rien n'est enregistré maintenant, le geste suivant de l'agent le fera.
  const finie = issue !== "arretee" && issue.status !== "unknown"
  if (!finie && inchange()) laisser(document, cellule, deja)
  if (issue === "arretee")
    throw refuser(
      "cancelled",
      "The user stopped this run. The cell may still be running, or may still start if it was waiting. The notebook is not saved on disk yet",
      outils,
      demande,
    )
  const { outputs, truncated } = normalizeOutputs(cellule.outputs)
  const save = finie ? await outils.verrou(() => enregistrer(document, { deja, enPlace, inchange })) : undefined
  return {
    operation: "execute",
    path,
    requestPath: demande.path,
    revision: outils.revision(),
    index: demande.index,
    ...issue,
    outputs,
    ...(truncated ? { truncated: true } : {}),
    ...(suivi.formatee() ? { formatted: true } : {}),
    ...(save ? { save } : {}),
  }
}
