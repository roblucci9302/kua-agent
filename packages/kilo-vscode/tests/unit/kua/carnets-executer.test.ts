// kua_change: essais de Kua. L'éditeur exécute une cellule d'un carnet Jupyter : la bonne, telle qu'elle a été montrée, une
// seule fois, et sans jamais dire « réussi » sans verdict. Coutures : le vrai `NotebookBridge` devant un faux moteur, le vrai
// `NotebookAdapter` devant un faux carnet et un faux noyau ; puis la carte d'accord et la ligne du fil.
import { describe, expect, it } from "bun:test"
import * as vscode from "vscode"
import { nomGeste } from "../../../../kilo-ui/src/kua/noms-outils"
import { noterLesCellules } from "../../../src/kua/carnets-executer"
import { NotebookAdapter } from "../../../src/services/notebook/adapter"
import { NotebookBridge } from "../../../src/services/notebook/bridge"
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
  /** Ce que fait le noyau quand il reçoit la cellule. */
  noyau?: (monte: Banc) => void
  /** Ce que fait l'utilisateur devant le choix du noyau. */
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
  const etat = { visible: false, noyaux: decor.noyaux ?? ["kua.faux/python"] }
  /** Un changement d'une cellule, comme l'éditeur l'annonce : d'abord au suivi posé à l'activation, puis au geste en cours. */
  const annoncer = (rang: number, change: { executionSummary?: Resume; outputs?: unknown[]; source?: string }) => {
    const { etat: vue, valeur } = items[rang]!
    if (change.executionSummary) vue.executionSummary = change.executionSummary
    if (change.outputs) vue.outputs = change.outputs
    if (change.source !== undefined) vue.source = change.source
    document.version++
    document.isDirty = true
    const event = { notebook: carnet, contentChanges: [], cellChanges: [{ ...change, cell: valeur }] }
    noterLesCellules(event as never) // as : relu par nous seuls
    for (const ecouter of ecoutes.change) ecouter(event as never) // as : idem
  }
  const enAttente = (rang = 0) => annoncer(rang, { executionSummary: {} })
  const demarrer = (rang = 0) => {
    enAttente(rang)
    annoncer(rang, { executionSummary: {} })
  }
  const finir = (success: boolean | undefined, rang = 0) =>
    annoncer(rang, { executionSummary: { success, executionOrder: 1, timing: { startTime: 1, endTime: 2 } } })
  const fermer = () => {
    document.isClosed = true
    for (const ecouter of ecoutes.close) ecouter(carnet)
  }

  const commandes: Record<string, () => unknown> = {
    [LISTER]: () => etat.noyaux.map((id) => ({ id, label: id })),
    [CHOISIR]: () => (decor.choisir ? decor.choisir(monte) : true),
    [LANCER]: () => {
      if (decor.noyau) return decor.noyau(monte)
      demarrer()
      annoncer(0, { outputs: [sortie("12")] })
      finir(true)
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
  }
  // as : exécuter n'utilise que ces dépendances-là ; une autre, appelée par erreur, ferait échouer l'essai.
  const deps = {
    documents: () => [carnet],
    execute: async (commande: string, args: unknown) => {
      appels.push({ commande, args })
      return commandes[commande]?.()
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
  const outils = { annoncer, enAttente, demarrer, finir, fermer, preparer, jouer, envoyes }
  const monte = { items, document, etat, compte, ecoutes, adaptateur, vise, ...outils }
  return monte
}
type Banc = ReturnType<typeof banc>

const vise = (rang: number) => ({ ranges: [{ start: rang, end: rang + 1 }], document: expect.anything() })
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
    expect(monte.envoyes(CHOISIR)).toEqual([])
    expect(monte.envoyes(LANCER)).toEqual([])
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
    expect(monte.envoyes(CHOISIR)).toEqual([])
  })

  it("aucun noyau : refusé, en disant quoi installer et de ne pas réessayer", async () => {
    const monte = banc({ noyaux: [] })
    const refus = await monte.preparer().catch((cause) => cause)
    expect(refus).toMatchObject({ code: "no_kernel" })
    for (const mot of [/kernel/, /Jupyter/, /Python/, /Do not try again/]) expect(refus.message).toMatch(mot)
    expect(monte.compte.montrer).toBe(0)
  })

  it("plusieurs noyaux, ou Jupyter sans noyau : le choix se fait avant la carte, sur le carnet affiché", async () => {
    const plusieurs = banc({ noyaux: ["a/un", "a/deux"] })
    expect(await plusieurs.preparer()).toMatchObject({ kernel: "ready" })
    expect(plusieurs.envoyes(CHOISIR)[0]).toMatchObject({ skipIfAlreadySelected: true, notebookEditor: {} })
    expect(plusieurs.compte.montrer).toBe(1)
    const choisir = (monte: Banc) => {
      monte.etat.noyaux = ["ms-toolsai.jupyter/python3"]
      return true
    }
    expect(await banc({ noyaux: [], extensions: [jupyter()], choisir }).preparer()).toMatchObject({ kernel: "ready" })
  })

  it("le choix refermé, une commande absente ou un choix sans noyau : refusé, rien d'exécuté", async () => {
    const plusieurs = ["a/un", "a/deux"]
    const refermes: Decor[] = [
      { noyaux: plusieurs, choisir: () => false },
      { noyaux: plusieurs, choisir: () => undefined },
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
    expect(monte.compte).toEqual({ montrer: 1, enregistrer: 1 })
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

  it("une cellule déjà en cours ou en attente n'est pas relancée ; vider ses sorties ne la croit pas en cours", async () => {
    for (const lancer of [(monte: Banc) => monte.enAttente(), (monte: Banc) => monte.demarrer()]) {
      const avant = banc()
      lancer(avant)
      await expect(avant.preparer()).rejects.toMatchObject({ code: "unsupported" })
      avant.finir(true)
      expect(await avant.preparer()).toMatchObject({ kernel: "ready" })
      const pendant = banc()
      await expect(pendant.jouer({ pendant: lancer })).rejects.toMatchObject({ code: "unsupported" })
      expect(pendant.envoyes(LANCER)).toEqual([])
    }
    const videe = banc()
    videe.demarrer()
    videe.finir(true)
    videe.annoncer(0, { outputs: [] })
    videe.annoncer(0, { executionSummary: {} })
    expect(await videe.preparer()).toMatchObject({ kernel: "ready" })
  })

  it("le noyau préparé a disparu, ou la confiance est retirée, pendant la carte : rien n'est envoyé", async () => {
    const monte = banc()
    await expect(monte.jouer({ pendant: ({ etat }) => void (etat.noyaux = ["b/autre"]) })).rejects.toMatchObject({
      code: "no_kernel",
    })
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

  it("en erreur, ou finie sans verdict, elle n'est jamais dite réussie, ni confondue avec la fois d'avant", async () => {
    const finir = (success?: boolean) => (monte: Banc) => {
      monte.demarrer()
      monte.finir(success)
    }
    expect(await banc({ noyau: finir(false) }).jouer()).toMatchObject({ status: "error", save: "saved" })
    expect(await banc({ noyau: finir() }).jouer()).toMatchObject({ status: "unknown", reason: "no_verdict" })
    const redite = banc({ timeout: 5, noyau: (monte) => monte.finir(true) })
    redite.demarrer()
    redite.finir(true)
    expect(await redite.jouer()).toMatchObject({ status: "unknown", reason: "not_started" })
  })

  it("un noyau muet, en panne ou trop long : issue inconnue, et la cellule n'est pas interrompue", async () => {
    const panne = () => {
      throw new Error("noyau arrêté")
    }
    for (const [noyau, reason] of [
      [() => {}, "not_started"],
      [panne, "not_started"],
      [(monte: Banc) => monte.enAttente(), "not_started"],
      [(monte: Banc) => monte.demarrer(), "still_running"],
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
    const choisir = ({ document }: Banc) => {
      document.isDirty = true
      document.version++
      return true
    }
    expect(await banc({ noyaux: ["a/un", "a/deux"], choisir }).jouer()).toMatchObject({ save: "saved" })
  })
})

const t = (langue: "fr" | "en") => (cle: string, valeurs?: Record<string, string>) =>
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
