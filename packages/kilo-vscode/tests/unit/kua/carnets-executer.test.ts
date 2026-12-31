// kua_change: essais de Kua. L'éditeur exécute une cellule d'un carnet Jupyter : la bonne, telle qu'elle a été montrée, une
// seule fois, et sans jamais dire « réussi » sans verdict. Coutures : le vrai `NotebookBridge` devant un faux moteur, le vrai
// `NotebookAdapter` devant un faux carnet et un faux noyau ; puis la carte d'accord et la ligne du fil.
import { describe, expect, it } from "bun:test"
import { readFileSync } from "node:fs"
import * as vscode from "vscode"
import { nomGeste } from "../../../../kilo-ui/src/kua/noms-outils"
import { traduireRefus } from "../../../../kilo-ui/src/kua/refus"
import { suivreLeLaisse } from "../../../src/kua/carnets"
import { NotebookAdapter } from "../../../src/services/notebook/adapter"
import { NotebookBridge } from "../../../src/services/notebook/bridge"
import { normalizeOutputs, normalizeSource } from "../../../src/services/notebook/output"
import type { NotebookAdapterDeps } from "../../../src/services/notebook/types"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"
import { lireCarnet, titreDuCarnet } from "../../../webview-ui/src/kua/carnet-lecture"
import { GESTES } from "../../../webview-ui/src/kua/noms-gestes"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { jouerCarte } from "./decor-carte"

const DOSSIER = "/projet"
const CARNET = "/projet/analyse.ipynb"
const SOURCE = "total = 12\nprint(total)"
const LANCER = "notebook.cell.execute"
const INTERROMPRE = "notebook.cell.cancelExecution"
const LISTER = "_resolveNotebookKernels"
const CHOISIR = "notebook.selectKernel"

type Resume = vscode.NotebookCellExecutionSummary

function cellule(source: string, kind = vscode.NotebookCellKind.Code) {
  const etat = { source, outputs: [] as unknown[], executionSummary: undefined as Resume | undefined }
  // as : l'adaptateur ne lit d'une cellule que ces quelques valeurs.
  const valeur = {
    kind,
    document: { languageId: "python", getText: () => etat.source },
    get outputs() {
      return etat.outputs
    },
    get executionSummary() {
      return etat.executionSummary
    },
  } as unknown as vscode.NotebookCell
  return { etat, valeur }
}
type Cellule = ReturnType<typeof cellule>

const sortie = (texte: string) => ({ items: [{ mime: "text/plain", data: new TextEncoder().encode(texte) }] })

type Extension = { id: string; isActive: boolean; packageJSON: unknown; activate: () => Promise<unknown> }
type Decor = {
  cellules?: Cellule[]
  noyaux?: string[]
  extensions?: Extension[]
  confiance?: boolean
  modifie?: boolean
  /** Le carnet demandé ne s'affiche pas : un autre reste devant. */
  cache?: boolean
  /** L'éditeur met en forme une cellule au moment de l'exécuter : un réglage de l'utilisateur. */
  formate?: boolean
  /** Ce que fait le noyau quand il reçoit la cellule ; la commande de l'éditeur ne finit que quand il rend la main. */
  noyau?: (monte: Banc) => unknown
  /** Ce que fait l'utilisateur devant la liste des noyaux. */
  choisir?: (monte: Banc) => unknown
  pendantLAffichage?: (monte: Banc) => void
  timeout?: number
}

function banc(decor: Decor = {}) {
  const items = decor.cellules ?? [cellule(SOURCE)]
  const appels: { commande: string; args: unknown }[] = []
  const compte = { enregistrer: 0, montrer: 0 }
  const document = {
    uri: { scheme: "file", fsPath: CARNET, path: CARNET, toString: () => `file://${CARNET}` },
    notebookType: "jupyter-notebook",
    isClosed: false,
    isDirty: decor.modifie ?? false,
    version: 1,
    get cellCount() {
      return items.length
    },
    getCells: () => items.map(({ valeur }) => valeur),
    cellAt: (rang: number) => items[rang]?.valeur,
    save: async () => {
      compte.enregistrer++
      document.isDirty = false
      return true
    },
  }
  const carnet = document as unknown as vscode.NotebookDocument // as : le reste ne sert pas ici
  const ecoutes = {
    change: new Set<(event: vscode.NotebookDocumentChangeEvent) => void>(),
    close: new Set<(ferme: vscode.NotebookDocument) => void>(),
  }
  const etat = { visible: false, noyaux: decor.noyaux ?? ["kua.faux/python"], choisi: "", listes: 0 }
  /** D'abord au suivi posé à l'activation, puis au geste en cours. */
  const diffuser = (change: { metadata?: object; cellChanges: object[] }, modifie: boolean) => {
    document.version++
    document.isDirty ||= modifie
    const event = { notebook: carnet, contentChanges: [], ...change }
    suivreLeLaisse(event as never) // as : relu par nous seuls
    for (const ecouter of ecoutes.change) ecouter(event as never) // as : idem
  }
  type Change = { executionSummary?: Resume; outputs?: unknown[]; source?: string; metadata?: object }
  /**
   * Un changement d'une cellule, comme l'éditeur l'annonce : un résumé seul ne rend pas le carnet modifié ; et chaque sortie
   * affichée d'une cellule exécutée depuis l'ouverture ajoute sa durée d'affichage, donc le même résumé une fois de plus.
   */
  const annoncer = (rang: number, change: Change) => {
    const { etat: vue, valeur } = items[rang]!
    if (change.executionSummary) vue.executionSummary = change.executionSummary
    if (change.outputs) vue.outputs = change.outputs
    if (change.source !== undefined) vue.source = change.source
    const texte = change.source === undefined ? {} : { document: valeur.document }
    const seul = Object.keys(change).every((cle) => cle === "executionSummary")
    diffuser({ cellChanges: [{ ...change, ...texte, cell: valeur }] }, !seul)
    if (change.outputs?.length && vue.executionSummary) afficher(rang)
  }
  /** La durée d'affichage d'une sortie : le résumé d'alors, inchangé. */
  const afficher = (rang: number) => annoncer(rang, { executionSummary: { ...items[rang]!.etat.executionSummary } })
  /** Le noyau écrit son nom et sa langue dans les métadonnées du carnet, pas d'une cellule. */
  const metadonnees = () => diffuser({ metadata: { language_info: { name: "python" } }, cellChanges: [] }, true)
  /** Le même résumé vide dit la mise en attente, puis le départ, l'abandon, une fin sans verdict ou une durée d'affichage. */
  const vide = (rang = 0) => annoncer(rang, { executionSummary: {} })
  const enAttente = vide
  /** Comme Jupyter : en attente, partie, puis numérotée. */
  const demarrer = (rang = 0) => {
    enAttente(rang)
    vide(rang)
    annoncer(rang, { executionSummary: { executionOrder: 1 } })
  }
  /** Le noyau dit l'heure du départ en même temps que le verdict. */
  const finir = (success: boolean | undefined, rang = 0, startTime = Date.now()) =>
    annoncer(rang, { executionSummary: { success, executionOrder: 1, timing: { startTime, endTime: startTime + 1 } } })
  const fermer = () => {
    document.isClosed = true
    for (const ecouter of ecoutes.close) ecouter(carnet)
  }

  /** Comme l'éditeur 1.143.1 : dit oui si ce noyau est choisi, choisit celui qu'on nomme, sinon ouvre sa liste. */
  const choisir = (options: { id?: string; extension?: string; skipIfAlreadySelected?: boolean }) => {
    const choisi = etat.noyaux.includes(etat.choisi) ? etat.choisi : undefined
    if (choisi && (options.skipIfAlreadySelected || options.id === choisi)) return true
    if (options.id !== undefined) {
      const voulu = `${options.extension}/${options.id}`
      if (!etat.noyaux.includes(voulu)) return false
      etat.choisi = voulu
      return true
    }
    etat.listes++
    return decor.choisir?.(monte) ?? false
  }
  const commandes: Record<string, (args: never) => unknown> = {
    [LISTER]: () => etat.noyaux.map((id) => ({ id, label: id })),
    [CHOISIR]: choisir,
    [LANCER]: () => {
      if (decor.noyau) return decor.noyau(monte)
      demarrer()
      for (const texte of ["1", "12"]) annoncer(0, { outputs: [sortie(texte)] })
      finir(true)
      afficher(0)
    },
    [INTERROMPRE]: () => undefined,
  }
  const editeur = {
    confiance: () => decor.confiance ?? true,
    visibles: () => (etat.visible ? [{ notebook: carnet } as unknown as vscode.NotebookEditor] : []), // as : idem
    montrer: async () => {
      compte.montrer++
      etat.visible = !decor.cache
      decor.pendantLAffichage?.(monte)
      return { notebook: carnet } as unknown as vscode.NotebookEditor // as : idem
    },
    extensions: () => decor.extensions ?? [],
    formate: () => decor.formate ?? false,
  }
  // as : exécuter n'utilise que ces dépendances-là ; une autre, appelée par erreur, ferait échouer l'essai.
  const deps = {
    documents: () => [carnet],
    execute: async (commande: string, args: unknown) => {
      appels.push({ commande, args })
      return commandes[commande]?.(args as never) // as : chaque commande sait ce qu'elle reçoit
    },
    change: (ecouter: (event: vscode.NotebookDocumentChangeEvent) => void) => {
      ecoutes.change.add(ecouter)
      return { dispose: () => ecoutes.change.delete(ecouter) }
    },
    close: (ecouter: (ferme: vscode.NotebookDocument) => void) => {
      ecoutes.close.add(ecouter)
      return { dispose: () => ecoutes.close.delete(ecouter) }
    },
  } as unknown as NotebookAdapterDeps
  const adaptateur = new NotebookAdapter(
    { validateAccess: () => true },
    { deps, editeur, timeout: decor.timeout, paths: { realpath: async (chemin) => chemin } },
  )
  const vise = { directory: DOSSIER, path: "analyse.ipynb", target: CARNET }
  const revision = async () =>
    (await adaptateur.prepare({ ...vise, index: 0, expectedRevision: "content:?" }).catch((cause) => cause)).currentRevision
  const preparer = async (index = 0) =>
    adaptateur.prepare({ ...vise, index, expectedRevision: await revision() })
  /** Le geste entier : préparer, puis exécuter ce qui a été montré ; `pendant` se joue entre les deux, carte ouverte. */
  const jouer = async ({
    index = 0,
    signal,
    pendant,
  }: { index?: number; signal?: AbortSignal; pendant?: (monte: Banc) => void } = {}) => {
    const prete = await preparer(index)
    pendant?.(monte)
    return adaptateur.execute({
      ...vise,
      index,
      signal,
      expectedRevision: prete.revision,
      approved: { language: prete.language, source: prete.source },
    })
  }
  const envoyes = (commande: string) => appels.filter((un) => un.commande === commande).map(({ args }) => args)
  const outils = { annoncer, afficher, metadonnees, vide, enAttente, demarrer, finir, fermer, preparer, jouer, envoyes }
  const monte = { items, document, etat, compte, ecoutes, adaptateur, vise, ...outils }
  return monte
}
type Banc = ReturnType<typeof banc>

const vise = (rang: number) => ({ ranges: [{ start: rang, end: rang + 1 }], document: expect.anything() })
/** Un noyau qui garde la main : la commande de l'éditeur ne finit pas. */
const sansFin = () => new Promise<never>(() => {})
/** Une promesse, et de quoi la tenir : attendre un fait, pas une durée. */
function fait() {
  const tenu = { venu: () => {} }
  const attendu = new Promise<void>((resolve) => (tenu.venu = resolve))
  return { venu: () => tenu.venu(), attendu }
}
const jupyter = (activate = async (): Promise<unknown> => undefined): Extension => ({
  id: "ms-toolsai.jupyter",
  isActive: false,
  packageJSON: { activationEvents: ["onLanguage:python", "onNotebook:jupyter-notebook"] },
  activate,
})

/** Le vrai pont entre un faux moteur et un faux adaptateur ; rend ce qui est appelé, répondu ou refusé. */
function pont() {
  const recus: { nom: string; demande: Record<string, unknown> }[] = []
  const reponses: { result?: { operation: string }; error?: { code: string } }[] = []
  const attente = { ...fait() }
  const moteur: { evenement?: (event: unknown, directory?: string) => void } = {}
  const repondre = async (reponse: (typeof reponses)[number]) => {
    reponses.push(reponse)
    attente.venu()
    return { data: true }
  }
  const connexion = {
    onEvent: (ecouter: typeof moteur.evenement) => {
      moteur.evenement = ecouter
      return () => {}
    },
    onStateChange: () => () => {},
    getClient: () => ({ kilocode: { notebook: { reply: repondre, reject: repondre } } }),
    getKnownDirectories: () => [DOSSIER],
  }
  const noter = (nom: string) => async (demande: Record<string, unknown>) => {
    recus.push({ nom, demande })
    return { operation: nom }
  }
  const adapter = Object.fromEntries(["read", "edit", "prepare", "execute"].map((nom) => [nom, noter(nom)]))
  // as never : le pont ne lit que ces quelques valeurs de la connexion et de l'adaptateur.
  const lien = new NotebookBridge(connexion as never, {
    create: async () => ({ adapter, dispose: () => {} }) as never,
    canonical: async (dossier) => dossier,
  })
  const commun = { id: "nbr_1", sessionID: "ses_1", path: "analyse.ipynb", target: CARNET, index: 0 }
  const demander = async (demande: Record<string, unknown>) => {
    const properties = { ...commun, expectedRevision: "content:1", ...demande }
    moteur.evenement?.({ id: "e1", type: "kilocode.notebook.requested", properties }, DOSSIER)
    await attente.attendu
    lien.dispose()
    return { recus, reponses }
  }
  return demander
}

describe("kua carnets : exécuter, l'éditeur", () => {
  it("un texte coupé ne garde pas le début d'un secret à cheval sur la coupe", () => {
    const cle = ["cle", "secrete", "du", "banc"].join("-")
    const texte = `${"ligne\n".repeat(20)}${cle}${"\nfin".repeat(20)}`
    const limite = texte.indexOf(cle) + 8
    // as : seules les données d'une sortie sont lues.
    const sortie = { items: [{ mime: "text/plain", data: new TextEncoder().encode(texte) }] } as vscode.NotebookCellOutput
    const attendu = "ligne\n".repeat(20)
    expect(normalizeOutputs([sortie], limite).outputs[0]).toMatchObject({ text: attendu, truncated: true })
    expect(normalizeSource(texte, limite)).toMatchObject({ text: attendu, truncated: true })
    expect(normalizeSource(cle, 8)).toMatchObject({ text: "", truncated: true })
    const erreur = { name: "E", message: `${"m ".repeat(4_996)}${cle}`, stack: "" }
    const rendue = { items: [{ mime: "application/vnd.code.notebook.error", data: new TextEncoder().encode(JSON.stringify(erreur)) }] }
    expect(normalizeOutputs([rendue as vscode.NotebookCellOutput]).outputs[0]).toMatchObject({ message: "m ".repeat(4_996) })
  })

  it("une opération que l'éditeur ne connaît pas n'exécute rien, et se refuse", async () => {
    for (const operation of ["inconnue", "constructor", ""]) {
      const { recus, reponses } = await pont()({ operation })
      expect(recus).toEqual([])
      expect(reponses).toMatchObject([{ error: { code: "unsupported" } }])
    }
  })

  it("préparer n'exécute pas, et exécuter transmet le fichier jugé et le code accepté", async () => {
    const prepare = await pont()({ operation: "prepare" })
    expect(prepare.recus).toMatchObject([
      { nom: "prepare", demande: { target: CARNET, index: 0, expectedRevision: "content:1" } },
    ])
    expect(prepare.reponses).toMatchObject([{ result: { operation: "prepare" } }])
    const approved = { language: "python", source: SOURCE }
    const execute = await pont()({ operation: "execute", approved })
    expect(execute.recus).toMatchObject([{ nom: "execute", demande: { target: CARNET, index: 0, approved } }])
    expect((await pont()({ operation: "prepare", index: "0" })).recus).toEqual([])
  })

  it("préparer rend le texte entier de la cellule ; un seul noyau : rien à choisir, rien d'exécuté", async () => {
    const monte = banc()
    const prete = await monte.preparer()
    expect(prete).toMatchObject({ operation: "prepare", index: 0, language: "python", source: SOURCE, kernel: "ready" })
    expect(prete.revision).toStartWith("content:")
    expect(monte.etat).toMatchObject({ choisi: "kua.faux/python", listes: 0 })
    expect(monte.envoyes(LANCER)).toEqual([])
  })

  it("un second noyau apparaît pendant la carte : celui d'avant reste choisi, et la cellule part sans autre question", async () => {
    const monte = banc()
    const pendant = ({ etat }: Banc) => void etat.noyaux.unshift("b/autre")
    expect(await monte.jouer({ pendant })).toMatchObject({ status: "success" })
    expect(monte.etat).toMatchObject({ choisi: "kua.faux/python", listes: 0 })
  })

  it("une cellule de texte, vide ou absente, un carnet changé ou un dossier sans confiance ne se préparent pas", async () => {
    const texte = cellule("# Titre", vscode.NotebookCellKind.Markup)
    const monte = banc({ cellules: [cellule(SOURCE), texte, cellule(" \n")] })
    for (const index of [1, 2, 3]) await expect(monte.preparer(index)).rejects.toMatchObject({ code: "invalid_cell" })
    await expect(
      monte.adaptateur.prepare({ ...monte.vise, index: 0, expectedRevision: "content:ancienne" }),
    ).rejects.toMatchObject({ code: "stale_revision" })
    await expect(banc({ confiance: false }).preparer()).rejects.toMatchObject({ code: "unsupported" })
    await expect(
      monte.adaptateur.prepare({ ...monte.vise, target: "/projet/autre.ipynb", index: 0, expectedRevision: "content:1" }),
    ).rejects.toMatchObject({ code: "invalid_path" })
  })

  it("un noyau pas encore réveillé l'est, et attendu, avant qu'on ne le cherche", async () => {
    const autre = { ...jupyter(async () => expect.unreachable()), id: "kua.autre", packageJSON: {} }
    const monte: Banc = banc({
      noyaux: [],
      extensions: [autre, jupyter(async () => void monte.etat.noyaux.push("ms-toolsai.jupyter/python3"))],
    })
    expect(await monte.preparer()).toMatchObject({ kernel: "ready" })
    expect(monte.etat.listes).toBe(0)
  })

  it("aucun noyau : refusé, en disant quoi installer et de ne pas réessayer", async () => {
    const monte = banc({ noyaux: [] })
    const refus = await monte.preparer().catch((cause) => cause)
    expect(refus).toMatchObject({ code: "no_kernel" })
    for (const mot of [/kernel/, /Jupyter/, /Python/, /Do not try again/]) expect(refus.message).toMatch(mot)
    expect(monte.compte.montrer).toBe(0)
  })

  it("plusieurs noyaux, ou Jupyter sans noyau : le choix se fait avant la carte, sur le carnet affiché", async () => {
    const prendre = (monte: Banc) => {
      monte.etat.choisi = "a/deux"
      return true
    }
    const plusieurs = banc({ noyaux: ["a/un", "a/deux"], choisir: prendre })
    expect(await plusieurs.preparer()).toMatchObject({ kernel: "ready" })
    expect(await plusieurs.preparer()).toMatchObject({ kernel: "ready" })
    expect(plusieurs.etat.listes).toBe(1)
    const choisir = ({ etat }: Banc) => {
      etat.choisi = "ms-toolsai.jupyter/python3"
      etat.noyaux = [etat.choisi]
      return true
    }
    expect(await banc({ noyaux: [], extensions: [jupyter()], choisir }).preparer()).toMatchObject({ kernel: "ready" })
  })

  it("le choix refermé, une commande absente ou un choix sans noyau : refusé, rien d'exécuté", async () => {
    const plusieurs = ["a/un", "a/deux"]
    const refermes: Decor[] = [
      { noyaux: plusieurs, choisir: () => false },
      { noyaux: plusieurs, choisir: () => undefined },
      // Une extension installée depuis la liste : l'éditeur dit oui, sans noyau choisi.
      { noyaux: plusieurs, choisir: () => true },
      { noyaux: plusieurs, choisir: () => Promise.reject(new Error("command not found")) },
      { noyaux: [], extensions: [jupyter()], choisir: () => true },
    ]
    for (const decor of refermes) {
      const monte = banc(decor)
      await expect(monte.jouer()).rejects.toMatchObject({ code: "no_kernel" })
      expect(monte.envoyes(LANCER)).toEqual([])
    }
  })

  it("la cellule s'exécute une seule fois, dans son carnet affiché, puis le carnet est enregistré", async () => {
    const monte = banc({ cellules: [cellule(SOURCE), cellule("autre = 1")] })
    expect(await monte.jouer()).toMatchObject({
      operation: "execute",
      status: "success",
      index: 0,
      outputs: [{ mime: "text/plain", text: "12" }],
      save: "saved",
    })
    expect(monte.envoyes(LANCER)).toEqual([vise(0)])
    expect(monte.compte.enregistrer).toBe(1)
    expect([monte.ecoutes.change.size, monte.ecoutes.close.size]).toEqual([0, 0])
  })

  it("un autre carnet reste devant : rien n'est envoyé, l'éditeur l'exécuterait à la place", async () => {
    const monte = banc({ cache: true })
    await expect(monte.jouer()).rejects.toMatchObject({ code: "unsupported" })
    expect(monte.envoyes(LANCER)).toEqual([])
  })

  it("le carnet change pendant la carte ou l'affichage, même dans une autre cellule : rien n'est envoyé", async () => {
    const deux = () => [cellule(SOURCE), cellule("autre = 1")]
    for (const rang of [0, 1]) {
      const changer = (monte: Banc) => monte.annoncer(rang, { source: "x = 0" })
      const pendantLaCarte = banc({ cellules: deux() })
      await expect(pendantLaCarte.jouer({ pendant: changer })).rejects.toMatchObject({ code: "stale_revision" })
      const pendantLAffichage = banc({ cellules: deux(), pendantLAffichage: changer })
      await expect(pendantLAffichage.jouer()).rejects.toMatchObject({ code: "stale_revision" })
      expect([...pendantLaCarte.envoyes(LANCER), ...pendantLAffichage.envoyes(LANCER)]).toEqual([])
    }
  })

  it("sans préparation, sans code accepté, ou avec un autre code que celui du carnet : rien n'est envoyé", async () => {
    const monte = banc()
    const refusee = await monte.adaptateur
      .prepare({ ...monte.vise, index: 0, expectedRevision: "content:?" })
      .catch((cause) => cause)
    const demande = { ...monte.vise, index: 0, expectedRevision: refusee.currentRevision }
    const approved = { language: "python", source: SOURCE }
    await expect(monte.adaptateur.execute({ ...demande, approved })).rejects.toMatchObject({ code: "unsupported" })
    await monte.preparer()
    await expect(monte.adaptateur.execute(demande)).rejects.toMatchObject({ code: "unsupported" })
    for (const autre of [{ ...approved, source: "x = 0" }, { ...approved, language: "r" }])
      await expect(monte.adaptateur.execute({ ...demande, approved: autre })).rejects.toMatchObject({
        code: "stale_revision",
      })
    expect(monte.envoyes(LANCER)).toEqual([])
  })

  it("déjà lancée par l'utilisateur, l'éditeur saute la nôtre : jamais dite réussie, et rien n'est interrompu", async () => {
    const partie = (monte: Banc) => {
      monte.enAttente()
      monte.vide()
    }
    const sortieEtFin = (monte: Banc) => {
      monte.afficher(0)
      monte.finir(true, 0, 1) // partie bien avant notre envoi
    }
    for (const [pendant, noyau] of [
      [(monte: Banc) => monte.enAttente(), () => {}],
      [(monte: Banc) => monte.demarrer(), () => {}],
      [(monte: Banc) => monte.demarrer(), sortieEtFin],
      [partie, sortieEtFin],
    ]) {
      const monte = banc({ noyau })
      expect(await monte.jouer({ pendant })).toMatchObject({ status: "unknown", reason: "abandoned" })
      expect(monte.envoyes(INTERROMPRE)).toEqual([])
    }
  })

  it("une cellule vide jamais finie, puis toutes les sorties effacées : l'agent exécute quand même", async () => {
    const monte = banc({
      cellules: [cellule("a = 1"), cellule(""), cellule(SOURCE)],
      noyau: (lui) => {
        lui.demarrer(2)
        lui.finir(true, 2)
      },
    })
    monte.demarrer(0)
    monte.finir(true, 0)
    for (const _ of [1, 2, 3]) monte.vide(1)
    expect(await monte.jouer({ index: 2 })).toMatchObject({ status: "success" })
    for (const rang of [0, 1, 2]) {
      monte.annoncer(rang, { outputs: [] })
      monte.vide(rang)
    }
    expect(await monte.jouer({ index: 2 })).toMatchObject({ status: "success" })
  })

  it("l'ancien numéro d'une cellule, affiché de nouveau, ne prouve rien de la nouvelle exécution", async () => {
    const muette = banc({ noyau: (lui) => lui.afficher(0) })
    muette.items[0]!.etat.executionSummary = { executionOrder: 3 }
    expect(await muette.jouer()).toMatchObject({ status: "unknown", reason: "abandoned" })
  })

  it("le noyau choisi change ou disparaît, ou la confiance est retirée, pendant la carte : rien n'est envoyé", async () => {
    const change = banc()
    const autre = ({ etat }: Banc) => {
      etat.choisi = "b/autre"
      etat.noyaux.push(etat.choisi)
    }
    await expect(change.jouer({ pendant: autre })).rejects.toMatchObject({ code: "no_kernel" })
    expect(change.envoyes(LANCER)).toEqual([])
    const monte = banc()
    await expect(monte.jouer({ pendant: ({ etat }) => void (etat.noyaux = ["b/autre"]) })).rejects.toMatchObject({
      code: "no_kernel",
    })
    expect(monte.etat.listes).toBe(0)
    const decor: Decor = {}
    const sansConfiance = banc(decor)
    await expect(sansConfiance.jouer({ pendant: () => void (decor.confiance = false) })).rejects.toMatchObject({
      code: "unsupported",
    })
    expect([...monte.envoyes(LANCER), ...sansConfiance.envoyes(LANCER)]).toEqual([])
  })

  it("arrêté entre le clic et le départ, même pendant l'affichage : rien n'est envoyé", async () => {
    const avant = new AbortController()
    const tot = banc()
    await expect(tot.jouer({ signal: avant.signal, pendant: () => avant.abort("cancelled") })).rejects.toMatchObject({
      code: "cancelled",
    })
    const pendant = new AbortController()
    const tard = banc({ pendantLAffichage: () => pendant.abort("cancelled") })
    await expect(tard.jouer({ signal: pendant.signal })).rejects.toMatchObject({ code: "cancelled" })
    for (const monte of [tot, tard]) expect([...monte.envoyes(LANCER), ...monte.envoyes(INTERROMPRE)]).toEqual([])
  })

  it("arrêtée en cours, la cellule est interrompue à sa place d'alors, et seulement si son carnet est affiché", async () => {
    const jouer = async (raison: string, pendant: (monte: Banc) => void) => {
      const parti = fait()
      const arret = new AbortController()
      const monte = banc({
        noyau: (lui) => {
          lui.demarrer()
          parti.venu()
          return sansFin()
        },
      })
      const issue = monte.jouer({ signal: arret.signal }).catch((cause) => cause)
      await parti.attendu
      pendant(monte)
      arret.abort(raison)
      expect(await issue).toMatchObject({ code: "cancelled" })
      return monte.envoyes(INTERROMPRE)
    }
    expect(await jouer("cancelled", ({ items }) => void items.unshift(cellule("neuve = 1")))).toEqual([vise(1)])
    expect(await jouer("cancelled", ({ etat }) => void (etat.visible = false))).toEqual([])
    expect(await jouer("cancelled", ({ items }) => void items.pop())).toEqual([])
    // Le moteur qui s'éteint ou se lasse n'est pas l'utilisateur qui dit « Arrêter ».
    for (const raison of ["timeout", "disposed"]) expect(await jouer(raison, () => {})).toEqual([])
  })

  /** L'utilisateur a un calcul en cours, la nôtre attend derrière, et il dit « Arrêter ». */
  const arreteeEnAttente = async (raison = "cancelled") => {
    const envoye = fait()
    const main = fait()
    const arret = new AbortController()
    const monte = banc({
      cellules: [cellule("long = 1"), cellule(SOURCE)],
      noyau: (lui) => {
        lui.enAttente(1)
        lui.annoncer(0, { outputs: [sortie("encore là")] })
        envoye.venu()
        return main.attendu
      },
    })
    const pendant = () => monte.demarrer(0)
    const issue = monte.jouer({ index: 1, signal: arret.signal, pendant }).catch((cause) => cause)
    await envoye.attendu
    arret.abort(raison)
    expect(await issue).toMatchObject({ code: "cancelled" })
    monte.annoncer(0, { outputs: [sortie("encore là, et là")] })
    expect(monte.envoyes(INTERROMPRE)).toEqual([])
    const guets = () => monte.ecoutes.change.size + monte.ecoutes.close.size
    return { monte, rendre: main.venu, guets }
  }

  it("arrêtée en attente : le calcul de l'utilisateur continue, puis la nôtre est interrompue dès qu'elle démarre", async () => {
    const { monte, guets } = await arreteeEnAttente()
    monte.finir(true, 0)
    monte.items.unshift(cellule("neuve = 1"))
    expect(monte.envoyes(INTERROMPRE)).toEqual([])
    monte.demarrer(2)
    monte.annoncer(2, { outputs: [sortie("trop tard")] })
    expect(monte.envoyes(INTERROMPRE)).toEqual([vise(2)])
    expect(guets()).toBe(0)
  })

  it("arrêtée en attente, partie pendant que son carnet est caché : interrompue quand il est de nouveau affiché", async () => {
    const { monte } = await arreteeEnAttente()
    monte.etat.visible = false
    monte.demarrer(1)
    expect(monte.envoyes(INTERROMPRE)).toEqual([])
    monte.etat.visible = true
    monte.annoncer(1, { outputs: [sortie("suite")] })
    expect(monte.envoyes(INTERROMPRE)).toEqual([vise(1)])
  })

  it("le guet d'une cellule arrêtée en attente se retire toujours, sans rien interrompre", async () => {
    const finie = ({ finir }: Banc) => finir(true, 1)
    const supprimee = ({ items, vide }: Banc) => {
      items.pop()
      vide(0)
    }
    for (const retirer of [finie, supprimee, ({ fermer }: Banc) => fermer()]) {
      const { monte, guets } = await arreteeEnAttente()
      expect(guets()).toBeGreaterThan(0)
      retirer(monte)
      expect([guets(), monte.envoyes(INTERROMPRE)]).toEqual([0, []])
    }
    const rendue = await arreteeEnAttente()
    rendue.rendre()
    await new Promise((resolve) => setImmediate(resolve)) // la commande de l'éditeur a fini
    rendue.monte.demarrer(1)
    expect([rendue.guets(), rendue.monte.envoyes(INTERROMPRE)]).toEqual([0, []])
    // Le moteur qui s'éteint ou se lasse n'a rien demandé d'arrêter : aucun guet.
    for (const raison of ["timeout", "disposed"]) expect((await arreteeEnAttente(raison)).guets()).toBe(0)
  })

  it("en erreur, ou finie sans verdict, elle n'est jamais dite réussie, ni confondue avec la fois d'avant", async () => {
    const finir = (success?: boolean) => (monte: Banc) => {
      monte.demarrer()
      monte.finir(success)
    }
    expect(await banc({ noyau: finir(false) }).jouer()).toMatchObject({ status: "error", save: "saved" })
    expect(await banc({ noyau: finir() }).jouer()).toMatchObject({ status: "unknown", reason: "no_verdict" })
    // Sans heure de départ, rien ne dit que ce verdict est celui de notre exécution.
    const sansHeure = (monte: Banc) => {
      monte.demarrer()
      monte.annoncer(0, { executionSummary: { success: true, executionOrder: 1 } })
    }
    expect(await banc({ noyau: sansHeure }).jouer()).toMatchObject({ status: "unknown", reason: "no_verdict" })
    const redite = banc({ noyau: (monte) => monte.finir(true) })
    redite.demarrer()
    redite.finir(true)
    expect(await redite.jouer()).toMatchObject({ status: "unknown", reason: "abandoned" })
  })

  it("abandonnée par le noyau : dit tout de suite, et la cellule reste exécutable", async () => {
    const abandon = (monte: Banc) => {
      monte.enAttente()
      monte.vide()
    }
    for (const noyau of [abandon, () => {}, () => Promise.reject(new Error("noyau arrêté"))]) {
      const monte = banc({ noyau })
      expect(await monte.jouer()).toMatchObject({ status: "unknown", reason: "abandoned" })
      expect(await monte.preparer()).toMatchObject({ kernel: "ready" })
    }
  })

  it("le noyau rend la main sans verdict, après un numéro ou une sortie : inconnue, et la cellule reste exécutable", async () => {
    const sansNumero = (monte: Banc) => {
      monte.enAttente()
      monte.vide()
      monte.annoncer(0, { outputs: [sortie("début")] })
    }
    for (const noyau of [sansNumero, (monte: Banc) => monte.demarrer()]) {
      const monte = banc({ noyau })
      expect(await monte.jouer()).toMatchObject({ status: "unknown", reason: "no_verdict" })
      expect(await monte.preparer()).toMatchObject({ kernel: "ready" })
    }
  })

  it("une sortie, une pause, une autre sortie : rien n'est conclu avant le verdict, avec ou sans numéro", async () => {
    for (const numero of [true, false]) {
      const pause = fait()
      const reprise = fait()
      const monte = banc({
        noyau: async (lui) => {
          if (numero) lui.demarrer()
          else for (const _ of [1, 2]) lui.vide()
          lui.annoncer(0, { outputs: [sortie("début")] })
          lui.afficher(0)
          pause.venu()
          await reprise.attendu
          lui.annoncer(0, { outputs: [sortie("début fin")] })
          lui.finir(true)
        },
      })
      const issue = monte.jouer()
      await pause.attendu
      reprise.venu()
      expect(await issue).toMatchObject({ status: "success", outputs: [{ text: "début fin" }], save: "saved" })
    }
  })

  it("mise en forme au départ par un réglage de l'utilisateur : dit, et enregistré ; sans ce réglage, c'est un changement", async () => {
    const noyau = (monte: Banc) => {
      monte.enAttente()
      monte.annoncer(0, { source: "total = 12\n\nprint(total)" })
      monte.vide()
      monte.finir(true)
    }
    expect(await banc({ formate: true, noyau }).jouer()).toMatchObject({
      status: "success",
      formatted: true,
      save: "saved",
    })
    expect(await banc({ noyau }).jouer()).toMatchObject({ status: "unknown", reason: "changed" })
    const apres = (monte: Banc) => {
      monte.demarrer()
      monte.annoncer(0, { source: "x = 0" })
    }
    expect(await banc({ formate: true, noyau: apres }).jouer()).toMatchObject({ status: "unknown", reason: "changed" })
  })

  it("un noyau muet ou trop long : issue inconnue, et la cellule n'est pas interrompue", async () => {
    const partieSansNumero = (monte: Banc) => {
      monte.enAttente()
      monte.vide()
      return sansFin()
    }
    const longue = (monte: Banc) => {
      monte.demarrer()
      return sansFin()
    }
    const enFile = (monte: Banc) => {
      monte.enAttente()
      return sansFin()
    }
    for (const [noyau, reason] of [
      [sansFin, "not_started"],
      [enFile, "not_started"],
      [partieSansNumero, "not_started"], // ni numéro, ni sortie : rien ne prouve qu'elle tourne
      [longue, "still_running"],
    ] as const) {
      const monte = banc({ noyau, timeout: 5 })
      const rendu = await monte.jouer()
      expect(rendu).toMatchObject({ status: "unknown", reason })
      expect(rendu.save).toBeUndefined()
      expect(monte.envoyes(INTERROMPRE)).toEqual([])
      expect(monte.compte.enregistrer).toBe(0)
    }
  })

  it("carnet refermé, ou cellule retouchée ou supprimée en cours : issue inconnue, dite, sans interrompre", async () => {
    for (const [pendant, reason] of [
      [(monte: Banc) => monte.fermer(), "closed"],
      [(monte: Banc) => monte.annoncer(0, { source: "x = 0" }), "changed"],
      [
        (monte: Banc) => {
          monte.items.shift()
          monte.annoncer(0, {})
        },
        "changed",
      ],
    ] as const) {
      const monte = banc({
        cellules: [cellule(SOURCE), cellule("autre = 1")],
        noyau: (lui) => {
          lui.demarrer()
          pendant(lui)
        },
      })
      expect(await monte.jouer()).toMatchObject({ status: "unknown", reason })
      expect(monte.envoyes(INTERROMPRE)).toEqual([])
      expect(monte.compte.enregistrer).toBe(0)
    }
  })

  it("ce que l'utilisateur était en train d'écrire n'est pas enregistré ; un simple choix de noyau ne l'empêche pas", async () => {
    const sien = banc({ modifie: true })
    expect(await sien.jouer()).toMatchObject({ status: "success", save: "kept_unsaved" })
    expect(sien.compte.enregistrer).toBe(0)
    const choisir = ({ document, etat }: Banc) => {
      etat.choisi = "a/un"
      document.isDirty = true
      document.version++
      return true
    }
    expect(await banc({ noyaux: ["a/un", "a/deux"], choisir }).jouer()).toMatchObject({ save: "saved" })
  })

  it("les métadonnées que le noyau écrit dans le carnet, avant, pendant ou après, ne passent pas pour l'utilisateur", async () => {
    const noyau = (monte: Banc) => {
      monte.demarrer()
      monte.metadonnees()
      monte.finir(true)
    }
    const monte = banc({ cellules: [cellule(SOURCE), cellule("autre = 1")], noyau })
    const pendant = () => monte.metadonnees()
    expect(await monte.jouer({ pendant })).toMatchObject({ status: "success", save: "saved" })
    monte.afficher(0)
    monte.metadonnees()
    expect(monte.document.isDirty).toBe(true)
    expect(await monte.jouer()).toMatchObject({ save: "saved" })
    // Une sortie effacée à la main, elle, est à l'utilisateur, même si des métadonnées suivent.
    const effacer = () => {
      monte.annoncer(1, { outputs: [] })
      monte.metadonnees()
    }
    expect(await monte.jouer({ pendant: effacer })).toMatchObject({ save: "kept_unsaved" })
    const sien = banc({ modifie: true, noyau })
    expect(await sien.jouer({ pendant: () => sien.metadonnees() })).toMatchObject({ save: "kept_unsaved" })
  })

  it("arrêtée ou d'issue inconnue, sa sortie tardive reste à l'agent : son geste suivant enregistre le carnet", async () => {
    for (const arretee of [false, true])
      for (const ecrit of [false, true]) {
        const parti = fait()
        const arret = new AbortController()
        const lancees = { nombre: 0 }
        const monte: Banc = banc({
          cellules: [cellule(SOURCE), cellule("autre = 1")],
          noyau: (lui) => {
            lancees.nombre++
            lui.demarrer(lancees.nombre - 1)
            if (lancees.nombre === 2) return lui.finir(true, 1)
            parti.venu()
            return arretee ? sansFin() : undefined // rendue sans verdict
          },
        })
        const premiere = monte.jouer({ signal: arret.signal }).catch((cause) => cause)
        await parti.attendu
        if (arretee) arret.abort("cancelled")
        const rendu = await premiere
        expect(rendu).toMatchObject(arretee ? { code: "cancelled" } : { status: "unknown" })
        expect(rendu.save).toBeUndefined()
        monte.annoncer(0, { outputs: [sortie("tard")] })
        monte.finir(true)
        monte.annoncer(0, { metadata: { execution_count: 1 } }) // l'éditeur recopie le numéro dans la cellule
        monte.metadonnees()
        expect(monte.document.isDirty).toBe(true)
        if (ecrit) monte.annoncer(1, { source: "à moi = 1" })
        expect(await monte.jouer({ index: 1 })).toMatchObject({
          status: "success",
          save: ecrit ? "kept_unsaved" : "saved",
        })
      }
  })
})

const t = (langue: "fr" | "en") => (cle: string, valeurs?: Record<string, string | number | boolean>) =>
  resolveTemplate(GESTES[langue][cle] ?? texteKua(langue, cle) ?? cle, valeurs)
const demande = (carnet: Record<string, unknown>) => ({
  toolName: "notebook_execute",
  args: { carnet: { outil: "notebook_execute", action: "execute", path: "analyse.ipynb", kind: "code", ...carnet } },
})

describe("kua carnets : exécuter, la carte et le fil", () => {
  it("la carte dit la cellule, le carnet et le vrai fichier, avec le code entier, signes cachés visibles", () => {
    const source = `${"a = 1\n".repeat(90)}b\u200b = 2`
    const lu = lireCarnet(demande({ cell: 3, language: "python", source, target: "donnees/vrai.ipynb" }))
    if (!lu) throw new Error("cette demande devait se lire")
    expect(titreDuCarnet("fr", lu)).toBe("Exécuter la cellule 3 du carnet analyse.ipynb (python)")
    expect(titreDuCarnet("en", lu)).toBe("Run cell 3 of the notebook analyse.ipynb (python)")
    expect(lu.vrai).toBe("donnees/vrai.ipynb")
    expect(lu.texte).toBe(`${"a = 1\n".repeat(90)}b\\u200b = 2`)
  })

  it("une demande mal formée, ou d'un autre outil, n'est pas prise pour une exécution", () => {
    const juste = { cell: 1, language: "python", source: "x" }
    for (const carnet of [
      { ...juste, action: "insert" },
      { ...juste, outil: "notebook_edit" },
      { ...juste, kind: "markdown" },
      { ...juste, cell: 0 },
      { cell: 1 },
    ])
      expect(lireCarnet(demande(carnet))).toBeUndefined()
    expect(lireCarnet({ toolName: "edit", args: demande(juste).args })).toBeUndefined()
  })

  it("à l'écran : le code entier, son nombre de lignes, l'avertissement et deux boutons, sans nom technique", async () => {
    await jouerCarte("carte-page-web", ["executer"])
  }, 60_000)

  it("refusée, l'utilisateur lit pourquoi dans sa langue : chaque phrase vient du code qui l'écrit", () => {
    const lire = (paquet: string, fichier = "carnets-executer") =>
      readFileSync(new URL(`../../../../${paquet}/src/kua/${fichier}.ts`, import.meta.url), "utf8")
    const [editeur, moteur, chemins] = [lire("kilo-vscode"), lire("opencode"), lire("opencode", "carnets")]
    const sansJupyter =
      "Rien n'a été exécuté : Jupyter n'est pas installé. Ajoute les extensions Jupyter et Python dans Kua, et Python sur ton ordinateur, puis ouvre le carnet et choisis un noyau."
    for (const [source, extrait, dit] of [
      [editeur, "No Jupyter kernel can run", sansJupyter],
      [editeur, "No kernel was chosen", "aucun noyau n'est choisi"],
      [editeur, "The Jupyter kernel of this notebook changed", "le noyau du carnet a changé"],
      [editeur, "could not check the kernels", "pas pu vérifier"],
      [editeur, "could not check the kernel of", "pas pu vérifier"],
      [editeur, "changed since you read it", "le carnet a changé"],
      [editeur, "no longer the one that was shown", "le carnet a changé"],
      [editeur, "has not trusted this folder", "confiance"],
      [editeur, "is not a code cell", "pas du code"],
      [editeur, "is empty: there is nothing", "vide"],
      [editeur, "is too long to be shown", "trop longue"],
      [moteur, "This cell is empty", "vide"],
      [moteur, "This cell is too long", "trop longue"],
      [moteur, "This cell holds invisible", "invisibles"],
      [editeur, "was not prepared and shown", "le carnet a changé"],
      [editeur, "The notebook was closed", "fermé"],
      [editeur, "is out of range", "n'existe pas"],
      [editeur, "could not show this notebook", "pas pu afficher"],
      [editeur, "stopped before the cell started", "avant le départ"],
      [moteur, "stopped before the cell started", "avant le départ"],
      [moteur, "The user did not click", "ton clic"],
      [editeur, "The user stopped this run", "Arrêté à ta demande"],
      [moteur, "The user stopped this run", "Arrêté à ta demande"],
      [chemins, "is outside the project", "hors du projet"],
      [chemins, "is ignored by the project", "ignoré"],
      [chemins, "This notebook does not exist", "n'existe pas"],
      [chemins, "The folder of this notebook does not exist", "n'existe pas"],
      [chemins, "This file is not a notebook", "pas un carnet"],
    ] as const) {
      // La phrase entière, entre ses guillemets, ses valeurs remplies.
      const ici = source.indexOf(extrait)
      expect([extrait, ici >= 0]).toEqual([extrait, true])
      const debut = Math.max(source.lastIndexOf('"', ici), source.lastIndexOf("`", ici))
      const phrase = source.slice(debut + 1, source.indexOf(source[debut]!, ici)).replace(/\$\{[^}]*\}/g, "3")
      const francais = traduireRefus(phrase, t("fr")) ?? ""
      expect(francais).toMatch(/^(?:Rien n'a été (?:exécuté|fait) : |Arrêté à ta demande\. )/)
      expect(francais).toContain(dit)
      expect(francais).not.toMatch(/\b(?:the|kernel|notebook|cell|run|user)\b/i)
      expect(traduireRefus(phrase, t("en"))).toMatch(/^(?:Nothing was (?:run|done): |Stopped as you asked\. )/)
    }
    // Modifier un carnet qui a changé n'est pas l'exécuter.
    expect(traduireRefus("The notebook changed since you read it", t("fr"))).toBeUndefined()
  })

  it("dans le fil, le geste a son nom et son carnet", () => {
    const input = { path: "etude/analyse.ipynb", index: 0, expected_revision: "content:1" }
    expect(nomGeste("notebook_execute", input, {}, t("fr"))).toEqual({
      title: "Exécuter une cellule",
      subtitle: "etude/analyse.ipynb",
      args: [],
    })
    expect(nomGeste("notebook_execute", input, {}, t("en"))?.title).toBe("Run a cell")
  })
})
