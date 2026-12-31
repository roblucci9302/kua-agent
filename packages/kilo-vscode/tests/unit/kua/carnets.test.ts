// kua_change: essais de Kua. L'agent modifie un carnet Jupyter par l'éditeur, sans l'abîmer. Coutures : le vrai
// `NotebookAdapter` devant un faux carnet ouvert, le vrai `NotebookBridge` devant un faux moteur, de vrais fichiers pour la
// création ; puis la carte d'accord et la ligne du fil.
import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { NotebookRequest } from "@kilocode/sdk/v2/client"
import * as vscode from "vscode"
import { nomGeste, nomOutil } from "../../../../kilo-ui/src/kua/noms-outils"
import { creerSeul, noterPropre } from "../../../src/kua/carnets"
import { NotebookAdapter } from "../../../src/services/notebook/adapter"
import { NotebookBridge } from "../../../src/services/notebook/bridge"
import { NotebookError } from "../../../src/services/notebook/path"
import type { NotebookAdapterDeps, NotebookCellInput, NotebookEdit } from "../../../src/services/notebook/types"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"
import { lireCarnet, titreDuCarnet } from "../../../webview-ui/src/kua/carnet-lecture"
import { GESTES } from "../../../webview-ui/src/kua/noms-gestes"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { jouerCarte } from "./decor-carte"

const DOSSIER = "/projet"
const CARNET = "/projet/analyse.ipynb"

/** Ce qu'une cellule porte en plus de son texte. */
type Acquis = {
  outputs?: vscode.NotebookCellOutput[]
  metadata?: Record<string, unknown>
  executionSummary?: vscode.NotebookCellExecutionSummary
}
type Cellule = { source: string; langue: string; kind?: vscode.NotebookCellKind } & Acquis

function cellule({
  source,
  langue,
  kind = vscode.NotebookCellKind.Code,
  outputs = [],
  metadata = {},
  executionSummary,
}: Cellule) {
  const etat = { source }
  // as : l'adaptateur ne lit d'une cellule que ces quelques valeurs.
  const valeur = {
    kind,
    outputs,
    metadata,
    executionSummary,
    document: {
      languageId: langue,
      getText: () => etat.source,
      positionAt: (offset: number) => ({ line: 0, character: offset }),
    },
  } as unknown as vscode.NotebookCell
  return { etat, valeur }
}

const uri = (chemin: string, scheme = "file") =>
  ({ scheme, fsPath: chemin, path: chemin, toString: () => `${scheme}://${chemin}` }) as unknown as vscode.Uri // as : idem

type Decor = {
  /** Où le carnet est déjà ouvert ; `null` : nulle part. */
  ouvert?: vscode.Uri | null
  modifie?: boolean
  ferme?: boolean
  cellules?: Cellule[]
  save?: () => Promise<boolean>
  realpath?: (chemin: string) => Promise<string>
  ouvrir?: () => Promise<never>
}

/** Un carnet, et l'adaptateur qui le modifie. Le faux éditeur applique les changements, et compte ce qu'on lui demande. */
function banc(decor: Decor = {}) {
  const items = (decor.cellules ?? [{ source: "x = 1", langue: "python" }]).map(cellule)
  const cellules = items.map(({ valeur }) => valeur)
  const appels = { ouvrir: 0, appliquer: 0, enregistrer: 0 }
  const document = {
    uri: decor.ouvert ?? uri(CARNET),
    isClosed: decor.ferme ?? false,
    isDirty: decor.modifie ?? false,
    /** Comme dans l'éditeur : monte à chaque changement, quel qu'il soit. */
    version: 1,
    get cellCount() {
      return cellules.length
    },
    getCells: () => cellules,
    cellAt: (rang: number) => cellules[rang],
    save: async () => {
      appels.enregistrer++
      const fait = await (decor.save?.() ?? Promise.resolve(true))
      if (fait) document.isDirty = false
      return fait
    },
  }
  type Change = { type: string; rang: number; cellule?: NotebookCellInput & Acquis }
  const changement = (type: string) => (rang: number, neuves?: unknown[]) =>
    ({ type, rang, cellule: neuves?.[0] }) as unknown as vscode.NotebookEdit // as : relu par `apply`, plus bas
  const deps: NotebookAdapterDeps = {
    documents: () => (decor.ouvert === null ? [] : [document as unknown as vscode.NotebookDocument]), // as : idem
    open: async () => {
      appels.ouvrir++
      if (decor.ouvrir) return decor.ouvrir()
      return document as unknown as vscode.NotebookDocument // as : idem
    },
    write: async () => {},
    apply: async (edit) => {
      appels.appliquer++
      const { type, rang, cellule: neuve } = (edit as unknown as { change: Change }).change // as : posé par `edit`, plus bas
      const valeurs = neuve
        ? [
            cellule({
              source: neuve.source,
              langue: neuve.language ?? "plaintext",
              kind: neuve.kind === "code" ? vscode.NotebookCellKind.Code : vscode.NotebookCellKind.Markup,
              outputs: neuve.outputs,
              metadata: neuve.metadata,
              executionSummary: neuve.executionSummary,
            }).valeur,
          ]
        : []
      cellules.splice(rang, type === "insert" ? 0 : 1, ...valeurs)
      document.isDirty = true
      document.version++
      return true
    },
    execute: async () => {
      throw new Error("jamais d'exécution ici")
    },
    change: () => ({ dispose: () => {} }),
    close: () => ({ dispose: () => {} }),
    uri: (chemin) => uri(chemin),
    edit: (_uri, [change]) => ({ change }) as unknown as vscode.WorkspaceEdit, // as : relu par `apply`
    insert: changement("insert"),
    replace: changement("replace"),
    delete: changement("delete"),
    cell: (neuve) => neuve as unknown as vscode.NotebookCellData, // as : relu par `apply`
  }
  const adaptateur = new NotebookAdapter(
    { validateAccess: () => true },
    { deps, paths: { realpath: decor.realpath ?? (async (chemin) => chemin) } },
  )
  const lire = (target?: string) =>
    adaptateur.read({ directory: DOSSIER, path: "analyse.ipynb", includeOutputs: false, ...(target ? { target } : {}) })
  const modifier = async (edit: NotebookEdit, { index = 0, target = CARNET, revision = "" } = {}) =>
    adaptateur.edit({
      directory: DOSSIER,
      path: "analyse.ipynb",
      target,
      index,
      expectedRevision: revision || (await lire()).revision,
      edit,
    })
  return { items, cellules, document, appels, adaptateur, deps, lire, modifier }
}

type Banc = ReturnType<typeof banc>

const AJOUT: NotebookEdit = { action: "insert", kind: "code", language: "python", source: "y = 2" }
const textes = (cellules: vscode.NotebookCell[]) => cellules.map((une) => une.document.getText())
const DEHORS = "/ailleurs/analyse.ipynb"
const LIEN = "/projet/lien.ipynb"
const AUTRE = "/projet/autre.ipynb"

/** Prévient dès que le geste relit le carnet ouvert : il ne reste alors que les vérifications d'avant l'écriture. */
function desQuIlEstRelu({ document }: Banc, prevenir: () => void) {
  const cellules = document.getCells
  document.getCells = () => {
    prevenir()
    return cellules()
  }
}

/** Le carnet est ouvert par un lien ; une seule des deux adresses change de but, avant l'écriture ou après elle. */
async function changerDeBut(adresse: typeof CARNET | typeof LIEN) {
  for (const quand of ["avant", "apres"] as const) {
    const etat = { relu: false }
    const monte: Banc = banc({
      ouvert: uri(LIEN),
      realpath: async (chemin) => {
        if (chemin === DOSSIER) return chemin
        const change = quand === "avant" ? etat.relu : monte.appels.appliquer > 0
        return chemin === adresse && change ? AUTRE : CARNET
      },
    })
    const { revision } = await monte.lire()
    desQuIlEstRelu(monte, () => (etat.relu = true))
    const fait = monte.modifier(AJOUT, { revision })
    if (quand === "avant") await expect(fait).rejects.toMatchObject({ code: "invalid_path" })
    else expect(await fait).toMatchObject({ save: "moved" })
    expect(monte.appels).toEqual({ ouvrir: 0, appliquer: quand === "avant" ? 0 : 1, enregistrer: 0 })
  }
}

const jetables: string[] = []
const dossierReel = () => {
  const dossier = realpathSync(mkdtempSync(path.join(os.tmpdir(), "kua-carnets-")))
  jetables.push(dossier)
  return dossier
}
afterEach(() => {
  for (const dossier of jetables.splice(0)) rmSync(dossier, { recursive: true, force: true })
})

describe("kua carnets : l'éditeur", () => {
  it("un carnet propre est modifié puis enregistré, et le résultat le dit", async () => {
    const { modifier, cellules, appels, document } = banc()
    expect(await modifier(AJOUT)).toMatchObject({ action: "insert", save: "saved" })
    expect(textes(cellules)).toEqual(["y = 2", "x = 1"])
    expect(appels).toEqual({ ouvrir: 0, appliquer: 1, enregistrer: 1 })
    expect(document.isDirty).toBe(false)
  })

  it("un carnet que l'utilisateur est en train de modifier n'est pas enregistré", async () => {
    const { modifier, cellules, appels } = banc({ modifie: true })
    expect(await modifier(AJOUT)).toMatchObject({ save: "kept_unsaved" })
    expect(cellules).toHaveLength(2)
    expect(appels.enregistrer).toBe(0)
  })

  it("un carnet rouvert avec des changements jamais enregistrés ne l'est pas : seul son onglet le dit", async () => {
    const { document, modifier, appels } = banc()
    // as never : l'éditeur ne construit ces onglets que lui-même.
    const onglets = vscode.window.tabGroups as unknown as { all: unknown[] }
    const input = Object.assign(new (vscode.TabInputNotebook as never as new () => object)(), { uri: uri(CARNET) })
    const groupe = (isDirty: boolean) => [{ tabs: [{ isDirty: true, input: {} }, { isDirty, input }] }]
    const avant = onglets.all
    try {
      noterPropre(document as unknown as vscode.NotebookDocument) // à l'ouverture, il se dit propre ; as : idem
      onglets.all = groupe(true)
      expect(await modifier(AJOUT)).toMatchObject({ save: "kept_unsaved" })
      expect(appels.enregistrer).toBe(0)
      onglets.all = groupe(false)
      expect(await banc().modifier(AJOUT)).toMatchObject({ save: "saved" })
    } finally {
      onglets.all = avant
    }
  })

  it("si l'utilisateur écrit juste avant l'enregistrement, rien n'est enregistré à sa place", async () => {
    const monte: Banc = banc({
      realpath: async (chemin) => {
        if (monte.appels.appliquer > 0) monte.items[0]!.etat.source = "x = 1 # à moi"
        return chemin
      },
    })
    expect(await monte.modifier(AJOUT)).toMatchObject({ save: "kept_unsaved" })
    expect(monte.appels.enregistrer).toBe(0)
  })

  it("un enregistrement raté est dit, qu'il rende faux ou qu'il échoue", async () => {
    for (const save of [async () => false, async () => Promise.reject(new Error("disque plein"))])
      expect(await banc({ save }).modifier(AJOUT)).toMatchObject({ save: "failed" })
  })

  it("un autre fichier que celui qui a été accepté n'est ni lu, ni modifié", async () => {
    const { modifier, lire, appels } = banc()
    await expect(modifier(AJOUT, { target: DEHORS })).rejects.toMatchObject({ code: "invalid_path" })
    await expect(lire(DEHORS)).rejects.toMatchObject({ code: "invalid_path" })
    expect(appels).toEqual({ ouvrir: 0, appliquer: 0, enregistrer: 0 })
  })

  it("un chemin qui change juste avant d'écrire arrête tout ; juste après, rien n'est enregistré", async () => {
    await changerDeBut(CARNET)
  })

  it("l'adresse du carnet ouvert est suivie de même, quand il est ouvert par un lien", async () => {
    await changerDeBut(LIEN)
  })

  it("un carnet qui mène ailleurs à peine ouvert n'est ni lu, ni modifié", async () => {
    const { revision } = await banc().lire()
    const monter = () => {
      const monte: Banc = banc({
        ouvert: null,
        realpath: async (chemin) => (chemin === CARNET && monte.appels.ouvrir > 0 ? AUTRE : chemin),
      })
      return monte
    }
    await expect(monter().lire()).rejects.toMatchObject({ code: "invalid_path" })
    const { modifier, appels } = monter()
    await expect(modifier(AJOUT, { revision })).rejects.toMatchObject({ code: "invalid_path" })
    expect(appels).toEqual({ ouvrir: 1, appliquer: 0, enregistrer: 0 })
  })

  it("après un enregistrement raté, la modification suivante ne met pas en cause l'utilisateur", async () => {
    const monte = banc({ save: async () => false })
    expect(await monte.modifier(AJOUT)).toMatchObject({ save: "failed" })
    for (const _ of [1, 2]) expect(await monte.modifier(AJOUT)).toMatchObject({ save: "earlier_unsaved" })
    expect(monte.appels.enregistrer).toBe(1)
    monte.document.version++ // l'utilisateur change le carnet à son tour
    for (const _ of [1, 2]) expect(await monte.modifier(AJOUT)).toMatchObject({ save: "kept_unsaved" })
  })

  it("un carnet fermé avant d'être enregistré, ou pendant, est dit fermé", async () => {
    for (const [quand, enregistrer] of [
      ["avant", 0],
      ["pendant", 1],
    ] as const) {
      const monte: Banc = banc({
        realpath: async (chemin) => {
          if (quand === "avant" && monte.appels.appliquer > 0) monte.document.isClosed = true
          return chemin
        },
        save: async () => {
          monte.document.isClosed = true
          return false
        },
      })
      expect(await monte.modifier(AJOUT)).toMatchObject({ save: "closed" })
      expect(monte.appels.enregistrer).toBe(enregistrer)
    }
  })

  it("remplacer par la même sorte garde les sorties, lues au dernier moment ; par une autre, elles partent", async () => {
    // as : l'adaptateur transporte une sortie sans la lire.
    const sortie = (texte: string) =>
      ({ items: [{ mime: "text/plain", data: new TextEncoder().encode(texte) }] }) as vscode.NotebookCellOutput
    const acquis = { metadata: { id: "a1", tags: ["utile"] }, executionSummary: { executionOrder: 4, success: true } }
    const remplacer = async (edit: NotebookEdit) => {
      const outputs = [sortie("avant")]
      const etat = { relu: false }
      const monte: Banc = banc({
        cellules: [{ source: "x = 1", langue: "python", outputs, ...acquis }],
        realpath: async (chemin) => {
          if (etat.relu && outputs.length === 1) outputs.push(sortie("pendant"))
          return chemin
        },
      })
      const { revision } = await monte.lire()
      desQuIlEstRelu(monte, () => (etat.relu = true))
      const { keptOutputs } = await monte.modifier(edit, { revision })
      const { outputs: gardees, metadata, executionSummary } = monte.cellules[0]!
      return { gardees, metadata, executionSummary, keptOutputs }
    }
    const code = { action: "replace", kind: "code", source: "x = 2" } satisfies NotebookEdit
    for (const edit of [code, { ...code, language: "r" }])
      expect(await remplacer(edit)).toEqual({
        gardees: [sortie("avant"), sortie("pendant")],
        ...acquis,
        keptOutputs: true,
      })
    const texte = await remplacer({ action: "replace", kind: "markdown", source: "# x" })
    expect(texte).toEqual({ gardees: [], metadata: {}, executionSummary: undefined, keptOutputs: undefined })
    expect((await banc().modifier(code)).keptOutputs).toBeUndefined()
  })

  it("fermé pendant la carte : rouvert tel qu'il est, et rien n'est écrit s'il a changé", async () => {
    const { revision } = await banc().lire()
    const change = banc({ ouvert: null, cellules: [{ source: "autre", langue: "python" }] })
    await expect(change.modifier(AJOUT, { revision })).rejects.toMatchObject({ code: "stale_revision" })
    const ferme = banc({ ferme: true })
    await expect(ferme.modifier(AJOUT, { revision })).rejects.toMatchObject({ code: "closed" })
    expect([change.appels.appliquer, ferme.appels.appliquer]).toEqual([0, 0])
    const pareil = banc({ ouvert: null })
    expect(await pareil.modifier(AJOUT, { revision })).toMatchObject({ save: "saved" })
  })

  it("un fichier abîmé ne s'ouvre pas : l'échec est dit, rien n'est écrit", async () => {
    const { modifier, appels } = banc({ ouvert: null, ouvrir: () => Promise.reject(new Error("Unexpected token")) })
    await expect(modifier(AJOUT, { revision: "content:avant" })).rejects.toThrow("Unexpected token")
    expect(appels).toEqual({ ouvrir: 1, appliquer: 0, enregistrer: 0 })
  })

  it("le carnet déjà ouvert sert, même ouvert par un lien ; une ancienne version affichée, jamais", async () => {
    const realpath = async (chemin: string) => (chemin === "/projet/lien.ipynb" ? CARNET : chemin)
    const parUnLien = banc({ ouvert: uri("/projet/lien.ipynb"), realpath, modifie: true })
    expect(await parUnLien.modifier(AJOUT)).toMatchObject({ save: "kept_unsaved" })
    expect(parUnLien.appels.ouvrir).toBe(0)
    const ancienne = banc({ ouvert: uri(CARNET, "git") })
    await ancienne.lire()
    expect(ancienne.appels.ouvrir).toBe(1)
  })

  it("sans langue, une cellule de code prend celle de ses voisines, sinon python", async () => {
    const langueDe = async (cellules: Cellule[], index: number, edit: NotebookEdit) => {
      const monte = banc({ cellules })
      return (await monte.modifier(edit, { index })).cell?.language
    }
    const code = { action: "insert", kind: "code", source: "1" } satisfies NotebookEdit
    const r = { source: "a", langue: "r" }
    const texte = { source: "# Titre", langue: "markdown", kind: vscode.NotebookCellKind.Markup }
    const brute = { source: "brut", langue: "raw" }
    const julia = { source: "b", langue: "julia" }
    expect(await langueDe([], 0, code)).toBe("python")
    expect(await langueDe([texte, brute], 2, code)).toBe("python")
    expect(await langueDe([r, texte], 2, code)).toBe("r")
    expect(await langueDe([julia, texte, texte, r], 4, code)).toBe("r")
    expect(await langueDe([julia, r], 1, { ...code, action: "replace" })).toBe("r")
    expect(await langueDe([r], 0, { ...code, language: "sql" })).toBe("sql")
    expect(await langueDe([r], 1, { action: "insert", kind: "markdown", source: "# Fin" })).toBe("markdown")
  })

  it("créer ne remplace jamais rien, pas même un lien cassé", async () => {
    const dossier = dossierReel()
    const [neuf, pris, casse] = ["neuf", "pris", "casse"].map((nom) => path.join(dossier, `${nom}.ipynb`))
    writeFileSync(pris!, "à moi")
    symlinkSync(path.join(dossier, "cible.ipynb"), casse!)
    const contenu = new TextEncoder().encode("{}")
    await creerSeul(neuf!, contenu)
    expect(readFileSync(neuf!, "utf8")).toBe("{}")
    for (const chemin of [pris!, casse!])
      await expect(creerSeul(chemin, contenu)).rejects.toMatchObject({ code: "already_exists" })
    expect(readFileSync(pris!, "utf8")).toBe("à moi")
    expect(lstatSync(casse!).isSymbolicLink()).toBe(true)
    expect(existsSync(path.join(dossier, "cible.ipynb"))).toBe(false)
  })

  it("l'éditeur, tel qu'il est livré, ne crée ni à travers un lien cassé, ni sur un fichier apparu entre-temps", async () => {
    const dossier = dossierReel()
    const pris = path.join(dossier, "pris.ipynb")
    symlinkSync(path.join(dossier, "cible.ipynb"), path.join(dossier, "casse.ipynb"))
    const vues = { pris: 0 }
    // Sans `deps` : ceux du produit. Le fichier de l'utilisateur paraît à la dernière vérification, avant l'écriture.
    const adaptateur = new NotebookAdapter({
      validateAccess: (chemin) => {
        if (chemin === pris && ++vues.pris === 2) writeFileSync(pris, "à moi")
        return true
      },
    })
    for (const nom of ["casse.ipynb", "pris.ipynb"])
      await expect(
        adaptateur.edit({
          directory: dossier,
          path: nom,
          target: path.join(dossier, nom),
          index: 0,
          edit: { action: "create" },
        }),
      ).rejects.toMatchObject({ code: "already_exists" })
    expect(vues.pris).toBe(2)
    expect(readFileSync(pris, "utf8")).toBe("à moi")
    expect(existsSync(path.join(dossier, "cible.ipynb"))).toBe(false)
  })

  it("créer : ailleurs que la place acceptée, rien n'est écrit ; à sa place, le carnet existe", async () => {
    const dossier = dossierReel()
    const { deps } = banc()
    const adaptateur = new NotebookAdapter(
      { validateAccess: () => true },
      { deps: { ...deps, write: (cible, contenu) => creerSeul(cible.fsPath, contenu) } },
    )
    const creer = (target: string) =>
      adaptateur.edit({ directory: dossier, path: "neuf.ipynb", target, index: 0, edit: { action: "create" } })
    await expect(creer(path.join(dossier, "autre.ipynb"))).rejects.toMatchObject({ code: "invalid_path" })
    expect(existsSync(path.join(dossier, "neuf.ipynb"))).toBe(false)
    expect(await creer(path.join(dossier, "neuf.ipynb"))).toMatchObject({ action: "create", save: "saved" })
    expect(JSON.parse(readFileSync(path.join(dossier, "neuf.ipynb"), "utf8"))).toMatchObject({ cells: [], nbformat: 4 })
  })

  it("le pont transmet la cible acceptée, et rend « already_exists » tel quel à l'agent", async () => {
    const cibles: unknown[] = []
    const rejets: { error: { code: string } }[] = []
    const signal: { finir?: () => void } = {}
    const fini = new Promise<void>((resolve) => (signal.finir = resolve))
    const moteur: { evenement?: (event: unknown, directory?: string) => void } = {}
    const connexion = {
      onEvent: (ecouter: typeof moteur.evenement) => {
        moteur.evenement = ecouter
        return () => {}
      },
      onStateChange: () => () => {},
      getClient: () => ({
        kilocode: {
          notebook: {
            reject: async (rejet: { error: { code: string } }) => {
              rejets.push(rejet)
              signal.finir?.()
              return { data: true }
            },
          },
        },
      }),
      getKnownDirectories: () => [DOSSIER],
    }
    const adapter = {
      edit: async (demande: { target?: string }) => {
        cibles.push(demande.target)
        throw new NotebookError("already_exists", "Notebook already exists")
      },
    }
    // as never : le pont ne lit que ces quelques valeurs de la connexion et de l'adaptateur.
    const pont = new NotebookBridge(connexion as never, {
      create: async () => ({ adapter, dispose: () => {} }) as never,
      canonical: async (dossier) => dossier,
    })
    const demande = {
      id: "nbr_1",
      sessionID: "ses_1",
      operation: "edit",
      path: "analyse.ipynb",
      target: CARNET,
      index: 0,
      edit: { action: "create" },
    } satisfies NotebookRequest & { target: string }
    moteur.evenement?.({ id: "e1", type: "kilocode.notebook.requested", properties: demande }, DOSSIER)
    await fini
    expect(cibles).toEqual([CARNET])
    expect(rejets.map(({ error }) => error.code)).toEqual(["already_exists"])
    pont.dispose()
  })
})

const t = (langue: "fr" | "en") => (cle: string, valeurs?: Record<string, string>) =>
  resolveTemplate(GESTES[langue][cle] ?? texteKua(langue, cle) ?? cle, valeurs)
const demande = (carnet: Record<string, unknown>) => ({
  toolName: "edit",
  args: { filepath: CARNET, carnet: { outil: "notebook_edit", path: "analyse.ipynb", ...carnet } },
})

describe("kua carnets : la carte et le fil", () => {
  it("la carte dit le geste, la cellule et le carnet, dans les deux langues", () => {
    const code = { cell: 3, kind: "code", language: "python", source: "print(1)" }
    for (const [carnet, fr, en] of [
      [
        { action: "insert", ...code },
        "Ajouter une cellule de code (python) à la place 3 du carnet analyse.ipynb",
        "Add a code cell (python) at position 3 of the notebook analyse.ipynb",
      ],
      [
        { action: "replace", ...code, kind: "markdown", language: undefined },
        "Remplacer la cellule 3 du carnet analyse.ipynb par une cellule de texte",
        "Replace cell 3 of the notebook analyse.ipynb with a text cell",
      ],
      [
        { action: "delete", cell: 3 },
        "Supprimer la cellule 3 du carnet analyse.ipynb",
        "Delete cell 3 of the notebook analyse.ipynb",
      ],
      [{ action: "create" }, "Créer le carnet vide analyse.ipynb", "Create the empty notebook analyse.ipynb"],
    ] as const) {
      const lu = lireCarnet(demande(carnet))
      if (!lu) throw new Error("cette demande devait se lire")
      expect(titreDuCarnet("fr", lu)).toBe(fr)
      expect(titreDuCarnet("en", lu)).toBe(en)
    }
  })

  it("le texte est entier, et chaque signe caché se voit", () => {
    const source = `${"a = 1\n".repeat(2_000)}b\u202e\u200b = 2`
    const lu = lireCarnet(demande({ action: "insert", cell: 1, kind: "code", source, path: "ana\u200blyse.ipynb" }))
    expect(lu?.texte).toBe(`${"a = 1\n".repeat(2_000)}b\\u202e\\u200b = 2`)
    expect(lu?.chemin).toBe("ana\\u200blyse.ipynb")
  })

  it("un lien montre aussi le vrai carnet ; une demande mal formée garde la carte ordinaire", () => {
    expect(lireCarnet(demande({ action: "delete", cell: 1, target: "donnees/vrai.ipynb" }))?.vrai).toBe("donnees/vrai.ipynb")
    for (const carnet of [
      { action: "constructor", cell: 1 },
      { action: "delete" },
      { action: "insert", cell: 1, kind: "code" },
      { action: "insert", cell: 1, source: "x" },
      { action: "create", path: 3 },
    ])
      expect(lireCarnet(demande(carnet))).toBeUndefined()
    expect(lireCarnet({ toolName: "bash", args: demande({ action: "create" }).args })).toBeUndefined()
    expect(lireCarnet({ toolName: "edit", args: { filepath: CARNET } })).toBeUndefined()
  })

  it("à l'écran, la carte montre la phrase et le texte entier, sans nom technique", async () => {
    await jouerCarte("carte-page-web", ["carnet"])
  }, 60_000)

  it("dans le fil, chaque geste a son nom et son carnet, jamais le texte de la cellule", () => {
    const input = { path: "etude/analyse.ipynb", action: "insert", source: "confidentiel" }
    for (const [action, fr, en] of [
      ["insert", "Ajouter une cellule", "Add a cell"],
      ["replace", "Remplacer une cellule", "Replace a cell"],
      ["delete", "Supprimer une cellule", "Delete a cell"],
      ["create", "Créer un carnet", "Create a notebook"],
    ] as const) {
      const dans = { ...input, action }
      expect(nomGeste("notebook_edit", dans, {}, t("fr"))).toEqual({ title: fr, subtitle: "etude/analyse.ipynb", args: [] })
      expect(nomGeste("notebook_edit", dans, {}, t("en"))?.title).toBe(en)
    }
    expect(nomGeste("notebook_edit", { ...input, action: "constructor" }, {}, t("fr"))?.title).toBe(
      nomOutil("notebook_edit", t("fr")),
    )
  })

  it("l'interrupteur expérimental a quitté l'écran", () => {
    const ecran = path.resolve(import.meta.dir, "../../../webview-ui/src/components/settings/ExperimentalTab.tsx")
    expect(readFileSync(ecran, "utf8")).not.toContain("nativeNotebookTools")
  })
})
