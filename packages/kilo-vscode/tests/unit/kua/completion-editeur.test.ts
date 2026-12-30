// kua_change: essais de Kua (« la complétion pendant la frappe »), côté éditeur : ce qui part, ce qui ne part jamais, et ce qui
// paraît au curseur. Couture : `enregistrerCompletion`, puis le fournisseur de texte grisé qu'il donne à l'éditeur, sur
// un vrai dossier, face à un faux moteur qui écoute sur cette machine. Un refus se lit au journal de ce moteur : vide.
// Chaque refus a son témoin, dans la même fenêtre : un fichier ordinaire dont la demande part.
import { afterEach, describe, expect, it, setSystemTime } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import * as completion from "../../../src/kua/completion"
import * as duMoteur from "../../../../opencode/src/kua/secrets"
import * as deLEditeur from "../../../src/kua/completion-secrets"
import { enregistrerCompletion } from "../../../src/kua/completion"
import { buildAutocompleteSettingsMessage, routeAutocompleteMessage } from "../../../src/services/autocomplete/settings"
import { CLES_COMPLETION, textesCompletion } from "../../../webview-ui/src/kua/completion-textes"
import { TelemetryProxy } from "../../../src/services/telemetry"
import { annonce, fauxServeur, fermerTout, liste, preparerAcces } from "./decor-acces"

const VARIABLE = "KUA_COMPLETION"
const ALLUMEE = "banc"
const MOT_DE_PASSE = "mot-de-passe-d-essai"
const MODELE = "kua/qwen/eco-1"
const ACCEPTEE = "kilocode.autocomplete.inline-completion.accepted"
const SECONDE = 1_000
const MINUTE = 60 * SECONDE

const fermetures: (() => void)[] = []
/** À faire à la fin de l'essai, en commençant par la dernière : une valeur posée deux fois retrouve la première. */
const fermer = (geste: () => void) => void fermetures.push(geste)

afterEach(() => {
  setSystemTime()
  for (const geste of fermetures.splice(0).reverse()) geste()
  fermerTout()
})

/** Pose une valeur sur le double de vscode, le temps d'un essai. */
function poser(objet: object, cle: string, valeur: unknown) {
  const avant = Object.getOwnPropertyDescriptor(objet, cle)
  Object.defineProperty(objet, cle, { configurable: true, writable: true, value: valeur })
  fermer(() => {
    if (avant) Object.defineProperty(objet, cle, avant)
    else Reflect.deleteProperty(objet, cle)
  })
}

function poserVariable(valeur: string | undefined) {
  const avant = process.env[VARIABLE]
  const mettre = (une: string | undefined) => {
    if (une === undefined) delete process.env[VARIABLE]
    else process.env[VARIABLE] = une
  }
  mettre(valeur)
  fermer(() => mettre(avant))
}

/** Un vrai dossier, dont le nom porte un accent. `fichiers` : chemin, contenu. */
function creerProjet(fichiers: Record<string, string> = {}) {
  const racine = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kua-complété-")))
  fermer(() => fs.rmSync(racine, { recursive: true, force: true }))
  for (const [chemin, contenu] of Object.entries({ "a.ts": "", ...fichiers })) {
    fs.mkdirSync(path.dirname(path.join(racine, chemin)), { recursive: true })
    fs.writeFileSync(path.join(racine, chemin), contenu)
  }
  return racine
}

function creerDossier() {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-choix-"))
  fermer(() => fs.rmSync(dossier, { recursive: true, force: true }))
  return dossier
}
const FICHIER_DES_CHOIX = "kua-completion.json"

type Demande = { methode: string; chemin: string; autorisation: string; dossier: string; corps: Record<string, unknown> }
const suite = (texte: string) => () => Response.json({ texte })
const refus = (statut: number, corps: object) => () => Response.json(corps, { status: statut })

/** `scene.retenue` : ce que ses réponses attendent ; `scene.arrivee` : appelée à chaque demande reçue. */
function fauxMoteur() {
  const demandes: Demande[] = []
  const scene: { repondre: () => Response; retenue?: Promise<void>; arrivee?: () => void; aPart?: boolean } = {
    repondre: suite("1"),
  }
  /** `scene.aPart` : chaque demande attend sa propre réponse, rendue par ces gestes, dans l'ordre d'arrivée. */
  const rendre: ((reponse?: () => Response) => void)[] = []
  const attentes: { nombre: number; finir: () => void }[] = []
  const enRoute = { maintenant: 0, max: 0 }
  const serveur = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(demande) {
      demandes.push({
        methode: demande.method,
        chemin: new URL(demande.url).pathname,
        autorisation: demande.headers.get("authorization") ?? "",
        dossier: decodeURIComponent(demande.headers.get("x-kilo-directory") ?? ""),
        corps: await demande.json(),
      })
      scene.arrivee?.()
      for (const { nombre, finir } of attentes) if (demandes.length >= nombre) finir()
      enRoute.max = Math.max(enRoute.max, ++enRoute.maintenant)
      const aPart = Promise.withResolvers<(() => Response) | undefined>()
      if (scene.aPart) rendre.push(aPart.resolve)
      else aPart.resolve(undefined)
      const choisie = await aPart.promise
      await scene.retenue
      enRoute.maintenant--
      return (choisie ?? scene.repondre)()
    },
  })
  const couper = () => void serveur.stop(true)
  fermer(couper)
  /** Fini quand le moteur a reçu ce nombre de demandes. */
  const recues = (nombre: number) =>
    new Promise<void>((finir) => (demandes.length >= nombre ? finir() : attentes.push({ nombre, finir })))
  return { demandes, scene, rendre, recues, enRoute, couper, adresse: `http://127.0.0.1:${serveur.port}` }
}

/** Le fichier ouvert dans l'éditeur ; `|` marque le curseur. */
function ouvrir(fichier: string, marque: string, { langue = "typescript", scheme = "file" } = {}) {
  const rang = marque.indexOf("|")
  const texte = marque.replace("|", "")
  const avant = texte.slice(0, rang).split("\n")
  const document = {
    uri: { scheme, fsPath: fichier, path: fichier, toString: () => `${scheme}://${fichier}` },
    fileName: fichier,
    languageId: langue,
    isUntitled: scheme === "untitled",
    version: 1,
    getText: () => texte,
    offsetAt: () => rang,
  }
  return { document, position: new vscode.Position(avant.length - 1, avant.at(-1)!.length) }
}

type Proposition = { insertText: string; range: unknown }
type Fournisseur = { provideInlineCompletionItems: (...args: unknown[]) => Promise<Proposition[]> }

/** Une fenêtre ouverte sur ce dossier. `acces` : ce qui choisit le modèle. Rien n'est enregistré si la fonction est éteinte. */
async function ouvrirFenetre(
  racine: string | undefined,
  {
    variable = ALLUMEE,
    acces = { pourCompletion: () => [MODELE] },
    adresse = true,
    dossier = creerDossier(),
  }: {
    variable?: string | null
    acces?: { pourCompletion?: () => string[] }
    adresse?: boolean
    /** Le dossier à elle de l'extension, partagé d'une fenêtre à l'autre. */
    dossier?: string
  } = {},
) {
  const moteur = fauxMoteur()
  /** `scene.figee` : la lecture de la configuration ne répond pas ; seul l'abandon de la demande la finit. */
  const scene: { petit?: string; surCommande?: () => void; figee?: boolean } = {}
  const enregistres: { selecteur: unknown; fournisseur: Fournisseur }[] = []
  const commandes = new Map<string, () => unknown>()
  const vus = { barres: 0, mesures: 0, kilo: 0, pressePapiers: 0, corrections: 0, abonnements: 0, clients: 0, messages: [] as unknown[] }
  /** Les suivis de l'éditeur encore en place. */
  const suivis = { vivants: 0 }

  poserVariable(variable ?? undefined)
  poser(vscode.workspace, "workspaceFolders", racine === undefined ? undefined : [{ uri: { fsPath: racine } }])
  poser(vscode.workspace, "isTrusted", true)
  poser(vscode.languages, "registerInlineCompletionItemProvider", (selecteur: unknown, fournisseur: Fournisseur) => {
    enregistres.push({ selecteur, fournisseur })
    return { dispose: () => {} }
  })
  poser(vscode.languages, "registerCodeActionsProvider", () => {
    vus.corrections++
    return { dispose: () => {} }
  })
  poser(vscode.commands, "registerCommand", (nom: string, geste: () => unknown) => {
    commandes.set(nom, geste)
    return { dispose: () => {} }
  })
  poser(vscode.commands, "executeCommand", async () => scene.surCommande?.())
  poser(vscode.window, "createStatusBarItem", () => {
    vus.barres++
    return { show: () => {}, hide: () => {}, dispose: () => {} }
  })
  for (const nom of ["showErrorMessage", "showWarningMessage", "showInformationMessage"])
    poser(vscode.window, nom, async (message: unknown) => void vus.messages.push(message))
  poser(vscode.env, "clipboard", {
    readText: async () => {
      vus.pressePapiers++
      return "copie"
    },
  })
  poser(TelemetryProxy, "capture", () => void vus.mesures++)
  const suivre = () => {
    suivis.vivants++
    let vivant = true
    return {
      dispose: () => {
        if (vivant) suivis.vivants--
        vivant = false
      },
    }
  }
  poser(vscode.window, "onDidChangeActiveTextEditor", suivre)
  poser(vscode.window, "onDidChangeTextEditorSelection", suivre)
  poser(vscode.workspace, "onDidChangeTextDocument", suivre)

  /** Ce que le fournisseur écoute : l'état du moteur, ses événements, et les changements de compte. */
  const ecoutes: ((recu?: unknown) => void)[] = []
  const abonner = (ecoute: unknown, geste?: unknown) => {
    vus.abonnements++
    ecoutes.push((typeof geste === "function" ? geste : ecoute) as (recu?: unknown) => void)
    return () => {}
  }
  const compte: (() => void)[] = []
  const client = {
    config: {
      get: async (_: unknown, options?: { signal?: AbortSignal }) => {
        if (scene.figee)
          await new Promise((_, rejeter) => options?.signal?.addEventListener("abort", () => rejeter(new Error("abandon"))))
        return { data: { small_model: scene.petit } }
      },
    },
    get kilo() {
      vus.kilo++
      return { profile: async () => ({ data: { balance: { balance: 5 } } }) }
    },
  }
  const connexion = {
    kuaAcces: {
      etat: () => ({ vitesses: {} }),
      surPanne: (prevenir: () => void) => {
        compte.push(prevenir)
        return () => {}
      },
      ...acces,
    },
    getConnectionState: () => "connected",
    getServerConfig: () => (adresse ? { baseUrl: moteur.adresse, password: MOT_DE_PASSE } : null),
    getClientAsync: async () => {
      vus.clients++
      return client
    },
    onStateChange: abonner,
    onEventFiltered: abonner,
  }
  const contexte = {
    subscriptions: [] as { dispose: () => void }[],
    globalState: { get: () => undefined, update: async () => {} },
    globalStorageUri: { fsPath: dossier },
  }
  fermer(() => {
    for (const inscrit of contexte.subscriptions) inscrit.dispose()
  })
  await enregistrerCompletion(contexte as never, connexion as never)

  /** Ce que l'éditeur montrerait en gris ; un chemin se lit depuis le projet. */
  async function demander(fichier: string, marque: string, options?: { langue?: string; scheme?: string }) {
    const [enregistre] = enregistres
    if (!enregistre) throw new Error("aucun fournisseur de texte grisé n'est enregistré")
    const { document, position } = ouvrir(path.resolve(racine ?? "/", fichier), marque, options)
    const jeton = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) }
    const rendu = await enregistre.fournisseur.provideInlineCompletionItems(document, position, {}, jeton)
    return { rendu, position }
  }
  const proposer = async (...args: Parameters<typeof demander>) => (await demander(...args)).rendu.map((une) => une.insertText)
  const completes = () => moteur.demandes.map(({ corps }) => corps.chemin)
  /** Les trois façons d'apprendre qu'on est reconnecté. */
  const reprises = {
    "le moteur repart": () => ecoutes[0]?.("connected"),
    "le moteur relit ses modèles": () => ecoutes[1]?.({ type: "global.disposed" }),
    "le compte change": () => compte.forEach((prevenir) => prevenir()),
  }
  return { moteur, scene, vus, suivis, enregistres, commandes, contexte, dossier, demander, proposer, completes, reprises }
}

describe("kua completion editeur : demande", () => {
  it("la suite paraît au curseur ; la demande porte le modèle, le chemin dans le projet, la langue et le texte autour", async () => {
    const racine = creerProjet({ "src/calcul.ts": "" })
    const { moteur, enregistres, demander } = await ouvrirFenetre(racine)
    moteur.scene.repondre = suite("41 + 1")
    const { rendu, position } = await demander("src/calcul.ts", "// début\nconst a = |\nconst b = 2\n")
    expect(position).toEqual(new vscode.Position(1, 10))
    expect(rendu.map(({ insertText, range }) => ({ insertText, range }))).toEqual([
      { insertText: "41 + 1", range: new vscode.Range(position, position) },
    ])
    expect(moteur.demandes).toEqual([
      {
        methode: "POST",
        chemin: "/kua/completion",
        autorisation: `Basic ${btoa(`kilo:${MOT_DE_PASSE}`)}`,
        dossier: racine,
        corps: {
          modele: MODELE,
          chemin: "src/calcul.ts",
          langue: "typescript",
          debut: "// début\nconst a = ",
          fin: "\nconst b = 2\n",
        },
      },
    ])
    expect(enregistres.map(({ selecteur }) => selecteur)).toEqual([{ scheme: "file" }])
  })

  it("une frappe qui prolonge la suite reprend la réponse déjà reçue", async () => {
    const { moteur, proposer } = await ouvrirFenetre(creerProjet())
    moteur.scene.repondre = suite("41 + 1")
    expect(await proposer("a.ts", "const a = |")).toEqual(["41 + 1"])
    expect(await proposer("a.ts", "const a = 4|")).toEqual(["1 + 1"])
    expect(moteur.demandes).toHaveLength(1)
  })

  it("une frappe pendant une demande en route ne la redouble pas", async () => {
    const { moteur, scene, proposer } = await ouvrirFenetre(creerProjet())
    const retenue = Promise.withResolvers<void>()
    const arrivee = Promise.withResolvers<void>()
    Object.assign(moteur.scene, { repondre: suite("41 + 1"), retenue: retenue.promise, arrivee: arrivee.resolve })
    const premiere = proposer("a.ts", "const a = |")
    await Promise.race([arrivee.promise, premiere])
    // La réponse ne part que lorsque la seconde frappe a passé les contrôles.
    const controlee = Promise.withResolvers<void>()
    scene.surCommande = controlee.resolve
    const seconde = proposer("a.ts", "const a = 4|")
    await Promise.race([controlee.promise, seconde])
    retenue.resolve()
    expect(await Promise.all([premiere, seconde])).toEqual([["41 + 1"], ["1 + 1"]])
    expect(moteur.demandes).toHaveLength(1)
  })

  const COUPABLE = { niveaux: ["low"], interrupteur: true }
  const FORT = annonce({ modele: "fort-1", reflexion: COUPABLE })
  const BAVARD = annonce({ modele: "eco-bavard", role: "economique", reflexion: { niveaux: ["low"], interrupteur: false } })
  const SANS_REFLEXION = annonce({ modele: "eco-simple", role: "economique" })
  const eco = (modele: string) => annonce({ modele, role: "economique", reflexion: COUPABLE })
  /** Le vrai accès, qui a lu cette liste chez notre serveur. */
  const lire = async (...modeles: unknown[]) => (await preparerAcces({ serveur: await fauxServeur(liste(...modeles)) })).acces

  it("le petit modèle choisi sert, s'il est économique et coupe sa réflexion", async () => {
    const acces = await lire(FORT, eco("eco-1"), eco("eco-2"))
    const { moteur, scene, proposer } = await ouvrirFenetre(creerProjet(), { acces })
    scene.petit = "kua/qwen/eco-2"
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    expect(moteur.demandes.map(({ corps }) => corps.modele)).toEqual(["kua/qwen/eco-2"])
  })

  it("un petit modèle fort, bavard, inconnu ou absent laisse la place au premier de la liste qui convient", async () => {
    const acces = await lire(FORT, BAVARD, eco("eco-1"), eco("eco-2"))
    const { moteur, scene, proposer } = await ouvrirFenetre(creerProjet(), { acces })
    for (const [rang, petit] of ["kua/qwen/fort-1", "kua/qwen/eco-bavard", "ailleurs/x", undefined].entries()) {
      scene.petit = petit
      expect(await proposer("a.ts", `const a${rang} = |`)).toEqual(["1"])
    }
    expect(moteur.demandes.map(({ corps }) => corps.modele)).toEqual(Array(4).fill("kua/qwen/eco-1"))
  })

  it("sans aucun modèle qui convienne, rien ne part", async () => {
    const acces = await lire(FORT, BAVARD)
    const { moteur, scene, proposer } = await ouvrirFenetre(creerProjet(), { acces })
    for (const petit of ["kua/qwen/fort-1", "kua/qwen/eco-bavard"]) {
      scene.petit = petit
      expect(await proposer("a.ts", "const a = |")).toEqual([])
    }
    expect(moteur.demandes).toEqual([])
  })

  it("un modèle économique sans aucune réflexion convient", async () => {
    const acces = await lire(FORT, BAVARD, SANS_REFLEXION)
    const { moteur, proposer } = await ouvrirFenetre(creerProjet(), { acces })
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    expect(moteur.demandes.map(({ corps }) => corps.modele)).toEqual(["kua/qwen/eco-simple"])
  })

  it("panne du fournisseur, réponse illisible ou moteur mort : pas de proposition, aucun message, et la suite revient", async () => {
    const { moteur, vus, proposer } = await ouvrirFenetre(creerProjet())
    moteur.scene.repondre = refus(502, { erreur: "fournisseur", statut: null })
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    // Recul : la frappe suivante ne redemande pas aussitôt.
    expect(await proposer("a.ts", "const b = |")).toEqual([])
    expect(moteur.demandes).toHaveLength(1)
    setSystemTime(new Date(Date.now() + 3 * SECONDE))
    moteur.scene.repondre = () => new Response("<html>")
    expect(await proposer("a.ts", "const c = |")).toEqual([])
    moteur.scene.repondre = suite("1")
    expect(await proposer("a.ts", "const d = |")).toEqual(["1"])
    expect(moteur.demandes).toHaveLength(3)
    moteur.couper()
    expect(await proposer("a.ts", "const e = |")).toEqual([])
    expect(vus.messages).toEqual([])
  })

  it("moteur sans adresse : la complétion ne demande pas de client, qui le relancerait", async () => {
    const { moteur, vus, proposer } = await ouvrirFenetre(creerProjet(), { adresse: false })
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect([vus.clients, moteur.demandes.length]).toEqual([0, 0])
  })

  it("un fichier que le moteur refuse ne fait pas taire les autres", async () => {
    const { moteur, proposer } = await ouvrirFenetre(creerProjet({ "b.ts": "" }))
    moteur.scene.repondre = refus(403, { erreur: "secrets" })
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    moteur.scene.repondre = suite("1")
    expect(await proposer("b.ts", "const b = |")).toEqual(["1"])
    expect(moteur.demandes).toHaveLength(2)
  })

  it("projet pas encore lu par le moteur : la même position est redemandée, une fois par frappe ; un vrai « rien » est gardé", async () => {
    const { moteur, vus, proposer } = await ouvrirFenetre(creerProjet())
    moteur.scene.repondre = () => Response.json({ texte: "", pasLu: true })
    for (let fois = 1; fois <= 3; fois++) {
      expect(await proposer("a.ts", "const a = |")).toEqual([])
      expect(moteur.demandes).toHaveLength(fois)
    }
    moteur.scene.repondre = suite("41 + 1")
    expect(await proposer("a.ts", "const a = |")).toEqual(["41 + 1"])
    moteur.scene.repondre = suite("")
    for (let fois = 0; fois < 2; fois++) expect(await proposer("a.ts", "const b = |")).toEqual([])
    expect(moteur.demandes).toHaveLength(5)
    expect(vus.messages).toEqual([])
  })

  it("ni barre d'état, ni commande manuelle, ni mesure d'audience, ni service de Kilo, ni presse-papiers, ni fichier suivi", async () => {
    const { vus, suivis, commandes, proposer } = await ouvrirFenetre(creerProjet())
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    await commandes.get(ACCEPTEE)?.()
    expect([...commandes.keys()]).toEqual([ACCEPTEE])
    expect(vus).toMatchObject({ barres: 0, mesures: 0, kilo: 0, pressePapiers: 0, corrections: 0, messages: [] })
    expect(suivis.vivants).toBe(0)
  })
})

/** La minuterie de 2 s, tenue par l'essai : elle ne s'écoule que sur ordre. Les autres minuteries restent vraies. */
function tenirLHorloge() {
  const vraie = globalThis.setTimeout
  const enAttente: (() => void)[] = []
  poser(globalThis, "setTimeout", (geste: () => void, delai?: number) =>
    delai === 2 * SECONDE ? void enAttente.push(geste) : vraie(geste, delai),
  )
  return () => enAttente.splice(0).forEach((geste) => geste())
}

/** Une fenêtre dont le moteur retient chaque réponse, et qui sait dire qu'une frappe est arrivée jusqu'à l'envoi. */
async function ouvrirRetenue() {
  const ecouler = tenirLHorloge()
  const fenetre = await ouvrirFenetre(creerProjet())
  fenetre.moteur.scene.aPart = true
  fermer(() => fenetre.moteur.rendre.forEach((rendre) => rendre()))
  const fournisseur = fenetre.enregistres[0]!.fournisseur as unknown as {
    fetchAndCacheSuggestion: (...args: unknown[]) => Promise<void>
  }
  const envoyer = fournisseur.fetchAndCacheSuggestion.bind(fournisseur)
  const envois: unknown[] = []
  let prevenir = () => {}
  fournisseur.fetchAndCacheSuggestion = (...args) => {
    const parti = envoyer(...args)
    envois.push(args[2])
    prevenir()
    return parti
  }
  /** Fini quand la frappe qui commence ainsi a atteint l'envoi. */
  const jusquaLEnvoi = (debut: string) =>
    new Promise<void>((finir) => {
      prevenir = () => void (envois.includes(debut) && finir())
      prevenir()
    })
  /** Tape, et rend la main une fois les contrôles passés : les frappes arrivent alors dans l'ordre. */
  async function frapper(marque: string) {
    const controlee = Promise.withResolvers<void>()
    fenetre.scene.surCommande = controlee.resolve
    const proposition = fenetre.proposer("a.ts", marque)
    await Promise.race([controlee.promise, proposition])
    await new Promise((finir) => setImmediate(finir))
    return { proposition }
  }
  const debuts = () => fenetre.moteur.demandes.map(({ corps }) => corps.debut)
  return { ...fenetre, ecouler, jusquaLEnvoi, frapper, debuts }
}

describe("kua completion editeur : cadence", () => {
  it("vingt frappes en rafale : deux demandes en route au plus, et la dernière position tapée est servie", async () => {
    const { moteur, ecouler, jusquaLEnvoi, frapper, debuts } = await ouvrirRetenue()
    const frappes = [await frapper("const a1 = |")]
    await moteur.recues(1)
    for (let rang = 2; rang <= 20; rang++) frappes.push(await frapper(`const a${rang} = |`))
    await jusquaLEnvoi("const a20 = ")
    // La première a 2 s : la suivante peut partir.
    ecouler()
    await moteur.recues(2)
    // Deux places prises : ces deux-là attendent, et la seconde remplace la première.
    frappes.push(await frapper("const b = |"))
    await jusquaLEnvoi("const b = ")
    frappes.push(await frapper("const c = |"))
    await jusquaLEnvoi("const c = ")
    moteur.rendre[1]!(suite("20"))
    await moteur.recues(3)
    moteur.rendre[2]!(suite("3"))
    expect(await frappes.at(-1)!.proposition).toEqual(["3"])
    expect(debuts()).toEqual(["const a1 = ", "const a20 = ", "const c = "])
    expect(moteur.enRoute.max).toBe(2)
  })

  it("une réponse arrivée après 2 s ne s'affiche jamais, ni tout de suite ni plus tard", async () => {
    const { moteur, ecouler, frapper } = await ouvrirRetenue()
    const lente = await frapper("const a = |")
    await moteur.recues(1)
    ecouler()
    moteur.rendre[0]!(suite("tard"))
    expect(await lente.proposition).toEqual([])
    const autre = await frapper("const b = |")
    await moteur.recues(2)
    moteur.rendre[1]!(suite("2"))
    expect(await autre.proposition).toEqual(["2"])
    const reprise = await frapper("const a = |")
    await moteur.recues(3)
    moteur.rendre[2]!(suite("frais"))
    expect(await reprise.proposition).toEqual(["frais"])
  })

  it("passerelle muette : l'éditeur continue, sans attente à l'écran ni message", async () => {
    const { moteur, vus, ecouler, jusquaLEnvoi, frapper } = await ouvrirRetenue()
    const premiere = await frapper("const a = |")
    await moteur.recues(1)
    ecouler()
    expect(await premiere.proposition).toEqual([])
    const seconde = await frapper("const b = |")
    await moteur.recues(2)
    ecouler()
    expect(await seconde.proposition).toEqual([])
    const troisieme = await frapper("const c = |")
    await jusquaLEnvoi("const c = ")
    await frapper("const d = |")
    await jusquaLEnvoi("const d = ")
    expect(await troisieme.proposition).toEqual([])
    expect(moteur.demandes).toHaveLength(2)
    expect(vus.messages).toEqual([])
  })

  /** Une demande en route, puis des frappes qui la prolongent : elles l'attendent. */
  async function prolonger(...suites: string[]) {
    const fenetre = await ouvrirRetenue()
    const premiere = await fenetre.frapper("const a = |")
    await fenetre.moteur.recues(1)
    const prolongees: Awaited<ReturnType<typeof fenetre.frapper>>[] = []
    for (const une of suites) prolongees.push(await fenetre.frapper(`const a = ${une}|`))
    return { ...fenetre, premiere, prolongees, derniere: prolongees.at(-1)!.proposition }
  }

  it("rafale qui se prolonge, réponse qui ne convient pas : la dernière position repart, une fois, et s'affiche", async () => {
    const { moteur, prolongees, derniere, debuts } = await prolonger("prix ", "prix * ")
    moteur.rendre[0]!(suite("0"))
    await Promise.race([moteur.recues(2), derniere])
    expect(debuts()).toEqual(["const a = ", "const a = prix * "])
    moteur.rendre[1]!(suite("quantite"))
    expect(await derniere).toEqual(["quantite"])
    expect(await prolongees[0]!.proposition).toEqual([])
    expect(moteur.demandes).toHaveLength(2)
  })

  it("la même, réponse passée au-delà de 2 s : la dernière position repart", async () => {
    const { moteur, ecouler, derniere, debuts } = await prolonger("prix * ")
    ecouler()
    await Promise.race([moteur.recues(2), derniere])
    expect(debuts()).toEqual(["const a = ", "const a = prix * "])
    moteur.rendre[1]!(suite("quantite"))
    expect(await derniere).toEqual(["quantite"])
  })

  it("rafale qui se prolonge : rien ne repart si la réponse convient, ni si elle fait taire", async () => {
    const convient = await prolonger("prix * ")
    convient.moteur.rendre[0]!(suite("prix * 2"))
    expect(await convient.derniere).toEqual(["2"])
    expect(convient.moteur.demandes).toHaveLength(1)
    const muette = await prolonger("prix * ")
    muette.moteur.rendre[0]!(refus(502, { erreur: "fournisseur", statut: 424 }))
    expect(await muette.derniere).toEqual([])
    expect(muette.moteur.demandes).toHaveLength(1)
  })

  it("le curseur est parti ailleurs, sur une suite déjà reçue : la rafale laissée ne repart pas", async () => {
    const { moteur, frapper } = await ouvrirRetenue()
    const connue = await frapper("const b = |")
    await moteur.recues(1)
    moteur.rendre[0]!(suite("2"))
    expect(await connue.proposition).toEqual(["2"])
    await frapper("const a = |")
    await moteur.recues(2)
    const prolongee = await frapper("const a = prix * |")
    expect(await (await frapper("const b = |")).proposition).toEqual(["2"])
    moteur.rendre[1]!(suite("0"))
    expect(await prolongee.proposition).toEqual([])
    expect(moteur.demandes).toHaveLength(2)
  })

  it("la position partie après une attente ne repart pas quand sa propre demande arrive", async () => {
    const { moteur, ecouler, jusquaLEnvoi, frapper, debuts } = await ouvrirRetenue()
    await frapper("const a = |")
    await moteur.recues(1)
    await frapper("const b = |")
    await jusquaLEnvoi("const b = ")
    await frapper("const c = |")
    await jusquaLEnvoi("const c = ")
    // La place se libère avant le délai de frappe de la dernière : c'est elle qui part, à la place de celle qui attendait.
    const derniere = await frapper("const d = |")
    moteur.rendre[0]!(suite("1"))
    await moteur.recues(2)
    await jusquaLEnvoi("const d = ")
    ecouler()
    expect(await derniere.proposition).toEqual([])
    await frapper("const e = |")
    await moteur.recues(3)
    expect(debuts()).toEqual(["const a = ", "const d = ", "const e = "])
  })

  it("une réponse trop tardive ou un refus ne retiennent pas la position : elle repart", async () => {
    const { moteur, ecouler, frapper, debuts } = await ouvrirRetenue()
    const tardive = await frapper("const a = |")
    await moteur.recues(1)
    ecouler()
    expect(await tardive.proposition).toEqual([])
    const reprise = await frapper("const a = |")
    await Promise.race([moteur.recues(2), reprise.proposition])
    moteur.rendre[1]!(refus(403, { erreur: "secrets" }))
    expect(await reprise.proposition).toEqual([])
    setSystemTime(new Date(Date.now() + 3 * SECONDE))
    const encore = await frapper("const a = |")
    await Promise.race([moteur.recues(3), encore.proposition])
    expect(debuts()).toEqual(Array(3).fill("const a = "))
  })

  /** La borne d'une demande, tenue par l'essai : elle ne tombe que sur ordre. */
  function tenirLaBorne() {
    const delais: number[] = []
    const bornes: AbortController[] = []
    poser(AbortSignal, "timeout", (delai: number) => {
      delais.push(delai)
      const borne = new AbortController()
      bornes.push(borne)
      return borne.signal
    })
    return { delais, tomber: () => bornes[0]!.abort() }
  }

  it("moteur figé sur la demande : abandonnée à 15 s, et la place est rendue", async () => {
    const { delais, tomber } = tenirLaBorne()
    const { moteur, frapper, debuts } = await ouvrirRetenue()
    const figee = await frapper("const a = |")
    await moteur.recues(1)
    expect(delais).toEqual([15 * SECONDE])
    tomber()
    expect(await figee.proposition).toEqual([])
    setSystemTime(new Date(Date.now() + 3 * SECONDE))
    await frapper("const b = |")
    await moteur.recues(2)
    expect(debuts()).toEqual(["const a = ", "const b = "])
  })

  it("moteur figé sur la configuration : la même borne, et la place est rendue", async () => {
    const { delais, tomber } = tenirLaBorne()
    const { moteur, scene, frapper, debuts } = await ouvrirRetenue()
    scene.figee = true
    const figee = await frapper("const a = |")
    expect(delais).toEqual([15 * SECONDE])
    tomber()
    expect(await figee.proposition).toEqual([])
    scene.figee = false
    setSystemTime(new Date(Date.now() + 3 * SECONDE))
    await frapper("const b = |")
    await moteur.recues(1)
    expect(debuts()).toEqual(["const b = "])
  })
})

describe("kua completion editeur : silences", () => {
  const panne = (statut: number) => refus(502, { erreur: "fournisseur", statut })
  const etat = () => completion.silenceDeLaCompletion?.()

  it("limite atteinte (402) : silence dix minutes, sans rien demander au service de Kilo", async () => {
    const depart = Date.parse("2026-12-29T23:00:00Z")
    setSystemTime(new Date(depart))
    const { moteur, vus, proposer } = await ouvrirFenetre(creerProjet())
    expect(etat()).toBeUndefined()
    moteur.scene.repondre = panne(402)
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect(etat()).toEqual({ motif: "limite", jusqua: depart + 10 * MINUTE })
    moteur.scene.repondre = suite("1")
    setSystemTime(new Date(depart + 10 * MINUTE - SECONDE))
    expect(await proposer("a.ts", "const b = |")).toEqual([])
    expect(moteur.demandes).toHaveLength(1)
    setSystemTime(new Date(depart + 10 * MINUTE))
    expect(await proposer("a.ts", "const c = |")).toEqual(["1"])
    expect(moteur.demandes).toHaveLength(2)
    expect(etat()).toBeUndefined()
    expect(vus).toMatchObject({ kilo: 0, messages: [] })
  })

  it("horloge avancée d'un jour puis corrigée : le silence ne dure pas un jour", async () => {
    const depart = Date.parse("2026-12-29T12:00:00Z")
    const { moteur, proposer } = await ouvrirFenetre(creerProjet())
    setSystemTime(new Date(depart + 24 * 60 * MINUTE))
    moteur.scene.repondre = panne(402)
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    setSystemTime(new Date(depart))
    moteur.scene.repondre = suite("1")
    expect(await proposer("a.ts", "const b = |")).toEqual(["1"])
    expect(etat()).toBeUndefined()
  })

  it("fournisseur fermé (424) : silence dix minutes", async () => {
    const depart = Date.parse("2026-12-29T12:00:00Z")
    setSystemTime(new Date(depart))
    const { moteur, proposer } = await ouvrirFenetre(creerProjet())
    moteur.scene.repondre = panne(424)
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect(etat()).toEqual({ motif: "ferme", jusqua: depart + 10 * MINUTE })
    moteur.scene.repondre = suite("1")
    setSystemTime(new Date(depart + 10 * MINUTE - SECONDE))
    expect(await proposer("a.ts", "const b = |")).toEqual([])
    expect(moteur.demandes).toHaveLength(1)
    setSystemTime(new Date(depart + 10 * MINUTE))
    expect(await proposer("a.ts", "const c = |")).toEqual(["1"])
    expect(etat()).toBeUndefined()
  })

  it("trop de demandes (429) : le recul court de Kilo, sans silence", async () => {
    const { moteur, proposer } = await ouvrirFenetre(creerProjet())
    moteur.scene.repondre = panne(429)
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect(etat()).toBeUndefined()
    moteur.scene.repondre = suite("1")
    expect(await proposer("a.ts", "const b = |")).toEqual([])
    expect(moteur.demandes).toHaveLength(1)
    setSystemTime(new Date(Date.now() + 3 * SECONDE))
    expect(await proposer("a.ts", "const c = |")).toEqual(["1"])
  })

  it("reconnexion ou nouveau compte : la suite revient tout de suite", async () => {
    const { moteur, proposer, reprises } = await ouvrirFenetre(creerProjet())
    for (const [rang, [nom, reprendre]] of Object.entries(reprises).entries()) {
      moteur.scene.repondre = panne(402)
      expect(await proposer("a.ts", `const a${rang} = |`)).toEqual([])
      reprendre()
      expect([nom, etat()]).toEqual([nom, undefined])
      moteur.scene.repondre = suite("1")
      expect([nom, await proposer("a.ts", `const b${rang} = |`)]).toEqual([nom, ["1"]])
    }
  })

  it("un refus d'avant la reconnexion, arrivé après elle, ne fait pas taire", async () => {
    const { moteur, frapper, reprises } = await ouvrirRetenue()
    const ancienne = await frapper("const a = |")
    await moteur.recues(1)
    reprises["le compte change"]()
    moteur.rendre[0]!(panne(402))
    expect(await ancienne.proposition).toEqual([])
    expect(etat()).toBeUndefined()
    const suivante = await frapper("const b = |")
    await moteur.recues(2)
    moteur.rendre[1]!(suite("2"))
    expect(await suivante.proposition).toEqual(["2"])
  })
})

describe("kua completion editeur : secrets", () => {
  /** Ses règles à lui ne citent aucun fichier de secrets : elles ne doivent pas ouvrir la porte. */
  const SANS_LES_CITER = { ".kilocodeignore": "dist/\n" }
  const SECRETS = { ".env": "A=1\n", "cle.pem": "x\n", "secrets/a.txt": "x\n" }

  it("un fichier de secrets ne donne aucune demande, même si .kilocodeignore ne le cite pas", async () => {
    const { completes, proposer } = await ouvrirFenetre(creerProjet({ ...SANS_LES_CITER, ...SECRETS }))
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    for (const fichier of Object.keys(SECRETS)) expect(await proposer(fichier, "A = |", { langue: "plaintext" })).toEqual([])
    expect(completes()).toEqual(["a.ts"])
  })

  it("un lien vers un fichier de secrets, ou à travers un dossier, n'en donne pas non plus", async () => {
    const racine = creerProjet({ ...SANS_LES_CITER, ...SECRETS })
    fs.symlinkSync(".env", path.join(racine, "notes.txt"))
    fs.symlinkSync("secrets", path.join(racine, "divers"))
    fs.symlinkSync("a.ts", path.join(racine, "lien.ts"))
    const { completes, proposer } = await ouvrirFenetre(racine)
    expect(await proposer("lien.ts", "const a = |")).toEqual(["1"])
    for (const lien of ["notes.txt", "divers/a.txt"]) expect(await proposer(lien, "A = |", { langue: "plaintext" })).toEqual([])
    expect(completes()).toEqual(["lien.ts"])
  })

  it("un fichier qui devient un lien vers un secret pendant le délai de frappe : rien ne part", async () => {
    const racine = creerProjet({ ...SANS_LES_CITER, ...SECRETS, "b.ts": "" })
    const { scene, completes, proposer } = await ouvrirFenetre(racine)
    // La première demande part sans délai, les suivantes attendent une pause.
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    const controle = Promise.withResolvers<void>()
    scene.surCommande = controle.resolve
    const attente = proposer("b.ts", "const b = |")
    await Promise.race([controle.promise, attente])
    fs.rmSync(path.join(racine, "b.ts"))
    fs.symlinkSync(".env", path.join(racine, "b.ts"))
    expect(await attente).toEqual([])
    expect(completes()).toEqual(["a.ts"])
  })

  it("un fichier hors du projet, jamais enregistré, effacé, ou qui n'est pas un fichier du disque : rien ne part", async () => {
    const dehors = path.join(creerProjet(), "a.ts")
    const racine = creerProjet({ "b.ts": "" })
    fs.symlinkSync(dehors, path.join(racine, "sortie.ts"))
    const { completes, proposer } = await ouvrirFenetre(racine)
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    for (const fichier of [dehors, "sortie.ts", "efface.ts"]) expect(await proposer(fichier, "const b = |")).toEqual([])
    for (const scheme of ["untitled", "git", "vscode-notebook-cell"])
      expect(await proposer("b.ts", "const b = |", { scheme })).toEqual([])
    expect(completes()).toEqual(["a.ts"])
  })

  it("un fichier écarté par .gitignore, ou par .kilocodeignore, l'est aussi ici", async () => {
    for (const regles of [".gitignore", ".kilocodeignore"]) {
      const { completes, proposer } = await ouvrirFenetre(creerProjet({ [regles]: "prive/\n", "prive/a.ts": "" }))
      expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
      expect(await proposer("prive/a.ts", "const a = |")).toEqual([])
      expect(completes()).toEqual(["a.ts"])
    }
  })

  it("la règle est celle du moteur, mot pour mot", () => {
    const extraire = (fichier: string) => {
      const source = fs.readFileSync(path.join(import.meta.dir, fichier), "utf8")
      const debut = source.indexOf("const MODELE_A_REMPLIR")
      const fin = source.indexOf("\n}\n", source.indexOf("export function estCheminDeSecrets"))
      if (debut === -1 || fin < debut) throw new Error(`pas pu vérifier : la règle a changé de place dans ${fichier}`)
      return source.slice(debut, fin)
    }
    expect(extraire("../../../src/kua/completion-secrets.ts")).toBe(extraire("../../../../opencode/src/kua/secrets.ts"))
    const chemins = [".env", "src/.ENV.local", "cle.pem", "a.key", ".npmrc", ".netrc", "a/secrets/b.ts", ".ssh/config", "", "../a.ts"]
    chemins.push("prod.env", "id_rsa", "infra/prod.tfvars", "cle.pem.old", ".aws/credentials")
    const ordinaires = ["id_rsa.pub", "prod.env.example", "src/a.ts", ".env.example", "secret.ts", "docs/secrets.md"]
    for (const chemin of [...chemins, ...ordinaires]) {
      expect([chemin, deLEditeur.estCheminDeSecrets(chemin)]).toEqual([chemin, duMoteur.estCheminDeSecrets(chemin)])
      expect([chemin, deLEditeur.estCheminDeSecrets(chemin)]).toEqual([chemin, chemins.includes(chemin)])
    }
  })
})

describe("kua completion ignores", () => {
  /** Ouvre ces fichiers l'un après l'autre, chacun avec son propre texte, et rend ceux dont la demande est partie. */
  async function partis(fenetre: Awaited<ReturnType<typeof ouvrirFenetre>>, ...fichiers: string[]) {
    const avant = fenetre.completes().length
    for (const [rang, fichier] of fichiers.entries()) await fenetre.proposer(fichier, `const a${avant}_${rang} = |`)
    return fenetre.completes().slice(avant)
  }
  /** Avec une liste à lui, Kilo ne lit plus `.gitignore` : ce qui suit ne tient qu'à nous. */
  const DE_KILO = { ".kilocodeignore": "dist/\n" }

  it("les deux listes présentes : chacune écarte ses fichiers", async () => {
    const racine = creerProjet({ ...DE_KILO, ".gitignore": "prive/\n*.local.ts\n", "dist/b.ts": "", "prive/b.ts": "", "src/b.local.ts": "" })
    const fenetre = await ouvrirFenetre(racine)
    expect(await partis(fenetre, "dist/b.ts", "prive/b.ts", "src/b.local.ts", "a.ts")).toEqual(["a.ts"])
  })

  it("une exception de l'une ne rouvre pas ce que l'autre ferme", async () => {
    for (const [ferme, ouvre] of [[".gitignore", ".kilocodeignore"], [".kilocodeignore", ".gitignore"]] as const) {
      const racine = creerProjet({ [ferme]: "b.ts\n", [ouvre]: "!b.ts\nc.ts\n", "b.ts": "", "c.ts": "" })
      expect(await partis(await ouvrirFenetre(racine), "b.ts", "c.ts", "a.ts")).toEqual(["a.ts"])
    }
  })

  it("la liste d'un sous-dossier compte, depuis lui ; elle ne rouvre pas un dossier ignoré plus haut", async () => {
    const racine = creerProjet({
      ...DE_KILO,
      ".gitignore": "prive/\n*.gen.ts\n",
      "app/.gitignore": "/b.ts\n!garde.gen.ts\n",
      "app/b.ts": "",
      "app/sous/b.ts": "",
      "app/garde.gen.ts": "",
      "app/autre.gen.ts": "",
      "prive/.gitignore": "!b.ts\n!*\n",
      "prive/b.ts": "",
    })
    const fenetre = await ouvrirFenetre(racine)
    const fichiers = ["app/b.ts", "app/autre.gen.ts", "prive/b.ts", "app/sous/b.ts", "app/garde.gen.ts"]
    expect(await partis(fenetre, ...fichiers)).toEqual(["app/sous/b.ts", "app/garde.gen.ts"])
  })

  it("une liste écrite, changée ou effacée après l'ouverture compte à la frappe suivante", async () => {
    const racine = creerProjet({ ...DE_KILO, "b.ts": "" })
    const fenetre = await ouvrirFenetre(racine)
    const liste = path.join(racine, ".gitignore")
    expect(await partis(fenetre, "b.ts")).toEqual(["b.ts"])
    fs.writeFileSync(liste, "b.ts\n")
    expect(await partis(fenetre, "b.ts", "a.ts")).toEqual(["a.ts"])
    fs.writeFileSync(liste, "# plus rien ici\n")
    expect(await partis(fenetre, "b.ts")).toEqual(["b.ts"])
    fs.writeFileSync(liste, "/b.ts\n")
    expect(await partis(fenetre, "b.ts")).toEqual([])
    fs.rmSync(liste)
    expect(await partis(fenetre, "b.ts")).toEqual(["b.ts"])
  })

  it("un fichier ignoré pendant le délai de frappe : rien ne part", async () => {
    const racine = creerProjet({ ...DE_KILO, "b.ts": "" })
    const { scene, completes, proposer } = await ouvrirFenetre(racine)
    // La première demande part sans délai, les suivantes attendent une pause.
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    const controle = Promise.withResolvers<void>()
    scene.surCommande = controle.resolve
    const attente = proposer("b.ts", "const b = |")
    await Promise.race([controle.promise, attente])
    fs.writeFileSync(path.join(racine, ".gitignore"), "b.ts\n")
    expect(await attente).toEqual([])
    expect(completes()).toEqual(["a.ts"])
  })

  it("un lien vers un fichier ignoré est ignoré, comme un lien ignoré vers un fichier ordinaire", async () => {
    const racine = creerProjet({ ...DE_KILO, ".gitignore": "prive/\nlien-ignore.ts\n", "prive/b.ts": "" })
    fs.symlinkSync("prive/b.ts", path.join(racine, "lien.ts"))
    fs.symlinkSync("a.ts", path.join(racine, "lien-ignore.ts"))
    fs.symlinkSync("a.ts", path.join(racine, "lien-permis.ts"))
    const fenetre = await ouvrirFenetre(racine)
    expect(await partis(fenetre, "lien.ts", "lien-ignore.ts", "lien-permis.ts")).toEqual(["lien-permis.ts"])
  })

  it("une liste illisible : aucune demande, jusqu'à ce qu'elle se lise", async () => {
    const racine = creerProjet({ ...DE_KILO, "app/b.ts": "" })
    const liste = path.join(racine, "app/.gitignore")
    // Un dossier de ce nom : il existe, et ne se lit pas.
    fs.mkdirSync(liste)
    const fenetre = await ouvrirFenetre(racine)
    expect(await partis(fenetre, "app/b.ts", "a.ts")).toEqual(["a.ts"])
    fs.rmdirSync(liste)
    expect(await partis(fenetre, "app/b.ts")).toEqual(["app/b.ts"])
  })

  it("accents, majuscules et marque d'encodage ne font passer aucun fichier ignoré", async () => {
    const racine = creerProjet({
      ...DE_KILO,
      ".gitignore": "\uFEFFb.ts\nprive\u0301e/\n*.cle.ts\n!C.cle.ts\n",
      "b.ts": "",
      "priv\u00e9e/b.ts": "",
      "c.cle.ts": "",
    })
    const fenetre = await ouvrirFenetre(racine)
    expect(await partis(fenetre, "b.ts", "priv\u00e9e/b.ts", "c.cle.ts", "a.ts")).toEqual(["a.ts"])
  })
})

describe("kua completion editeur : dossier non approuve", () => {
  it("rien ne part d'un dossier non approuvé ; une fois approuvé, la suite vient", async () => {
    const { completes, proposer } = await ouvrirFenetre(creerProjet())
    poser(vscode.workspace, "isTrusted", false)
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect(completes()).toEqual([])
    poser(vscode.workspace, "isTrusted", true)
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    expect(completes()).toEqual(["a.ts"])
  })
})

describe("kua completion editeur : eteinte", () => {
  it("sans la variable du banc, ou avec une autre valeur, rien n'est enregistré", async () => {
    const racine = creerProjet()
    for (const variable of [null, "", "0", "1", "true", "BANC", "banc "]) {
      const { enregistres, commandes, contexte, vus, suivis } = await ouvrirFenetre(racine, { variable })
      expect({ variable, enregistres, commandes: commandes.size, inscrits: contexte.subscriptions.length }).toEqual({
        variable,
        enregistres: [],
        commandes: 0,
        inscrits: 0,
      })
      expect([vus.abonnements, suivis.vivants]).toEqual([0, 0])
    }
    expect((await ouvrirFenetre(racine)).enregistres).toHaveLength(1)
  })

  it("sans dossier ouvert, rien n'est enregistré, même au banc", async () => {
    expect((await ouvrirFenetre(undefined)).enregistres).toEqual([])
    expect((await ouvrirFenetre(creerProjet())).enregistres).toHaveLength(1)
  })

  it("allumée au banc, la saisie assistée du composeur reste coupée", async () => {
    const { proposer } = await ouvrirFenetre(creerProjet())
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    // Un ancien réglage la demande encore.
    const lire = (cle: string, repli?: unknown) => (cle === "enableChatAutocomplete" ? true : repli)
    poser(vscode.workspace, "getConfiguration", () => ({ get: lire }))
    expect(buildAutocompleteSettingsMessage().settings.enableChatAutocomplete).toBe(false)
  })
})

describe("kua completion reglages", () => {
  /** Ce que la page envoie à l'extension, et ce qu'elle en reçoit. */
  async function envoyer(geste: string, valeur?: unknown) {
    const recus: unknown[] = []
    const message = { type: "kuaCompletion", geste, valeur }
    await routeAutocompleteMessage(message, (une) => void recus.push(une))
    return recus
  }
  const repondu = (completion: object) => [expect.objectContaining({ type: "kuaCompletionEtat", completion })]
  const choix = (dossier: string) => path.join(dossier, FICHIER_DES_CHOIX)
  const Reglages = async () => (await import("../../../src/kua/completion-reglages")).ReglagesCompletion
  const DEFAUT = { presente: true, allumee: true, ecartes: [] as string[] }

  it("l'onglet n'est annoncé que quand la complétion est enregistrée", async () => {
    await ouvrirFenetre(creerProjet(), { variable: null })
    expect(await envoyer("lire")).toEqual(repondu({ presente: false }))
    await ouvrirFenetre(creerProjet())
    expect(await envoyer("lire")).toEqual(repondu(DEFAUT))
  })

  it("l'interrupteur éteint ne demande rien, pas même le modèle, et le rallumer repart", async () => {
    const { moteur, vus, proposer } = await ouvrirFenetre(creerProjet())
    expect(await envoyer("allumer", false)).toEqual(repondu({ ...DEFAUT, allumee: false }))
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect([moteur.demandes.length, vus.clients]).toEqual([0, 0])
    await envoyer("allumer", true)
    expect(await proposer("a.ts", "const b = |")).toEqual(["1"])
  })

  it("une pause de dix minutes coupe, dit l'heure de reprise, et finit seule", async () => {
    const depart = Date.now()
    setSystemTime(new Date(depart))
    const { moteur, vus, proposer } = await ouvrirFenetre(creerProjet())
    expect(await envoyer("pause", "10min")).toEqual(repondu({ ...DEFAUT, pause: { jusqua: depart + 10 * MINUTE } }))
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect([moteur.demandes.length, vus.clients]).toEqual([0, 0])
    setSystemTime(new Date(depart + 10 * MINUTE))
    expect(await proposer("a.ts", "const b = |")).toEqual(["1"])
    expect(await envoyer("lire")).toEqual(repondu(DEFAUT))
  })

  it("« Reprendre maintenant » lève la pause d'une heure comme celle de la fenêtre, qui n'est pas gardée", async () => {
    const { moteur, dossier, proposer } = await ouvrirFenetre(creerProjet())
    for (const [rang, duree] of ["1h", "fenetre"].entries()) {
      await envoyer("pause", duree)
      const garde = fs.existsSync(choix(dossier)) ? fs.readFileSync(choix(dossier), "utf8") : ""
      expect(garde.includes("jusqua")).toBe(duree === "1h")
      expect(await proposer("a.ts", `const x${rang} = |`)).toEqual([])
      expect(await envoyer("reprendre")).toEqual(repondu(DEFAUT))
      expect(await proposer("a.ts", `const y${rang} = |`)).toEqual(["1"])
    }
    expect(moteur.demandes).toHaveLength(2)
  })

  it("une horloge qui recule ne rallonge pas la pause", async () => {
    const depart = Date.now()
    setSystemTime(new Date(depart))
    const { proposer } = await ouvrirFenetre(creerProjet())
    await envoyer("pause", "10min")
    const recule = depart - 120 * MINUTE
    setSystemTime(new Date(recule))
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    expect(await envoyer("lire")).toEqual(repondu({ ...DEFAUT, pause: { jusqua: recule + 10 * MINUTE } }))
    setSystemTime(new Date(recule + 10 * MINUTE))
    expect(await proposer("a.ts", "const b = |")).toEqual(["1"])
  })

  it("« Pas dans ces fichiers » : extension ou nom, sans casse, même par un lien ; retiré, le fichier repart", async () => {
    const racine = creerProjet({ "notes/LISEZ.MD": "", Dockerfile: "", "b.ts": "" })
    fs.symlinkSync(path.join(racine, "Dockerfile"), path.join(racine, "lien.ts"))
    const { vus, completes, proposer } = await ouvrirFenetre(racine)
    await envoyer("ecarter", ".md")
    expect(await envoyer("ecarter", " Dockerfile ")).toEqual(repondu({ ...DEFAUT, ecartes: [".md", "Dockerfile"] }))
    for (const fichier of ["notes/LISEZ.MD", "Dockerfile", "lien.ts"]) expect(await proposer(fichier, "const a = |")).toEqual([])
    expect([completes(), vus.clients]).toEqual([[], 0])
    expect(await proposer("b.ts", "const a = |")).toEqual(["1"])
    await envoyer("retirer", ".md")
    expect(await proposer("notes/LISEZ.MD", "const b = |")).toEqual(["1"])
    expect(completes()).toEqual(["b.ts", "notes/LISEZ.MD"])
  })

  it("un texte gris déjà montré ne revient pas une fois éteinte", async () => {
    const { proposer } = await ouvrirFenetre(creerProjet())
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    await envoyer("allumer", false)
    expect(await proposer("a.ts", "const a = |")).toEqual([])
  })

  it("une réponse partie avant la pause n'est pas montrée", async () => {
    const { moteur, proposer } = await ouvrirFenetre(creerProjet())
    const retenue = Promise.withResolvers<void>()
    Object.assign(moteur.scene, { retenue: retenue.promise })
    const partie = proposer("a.ts", "const a = |")
    await moteur.recues(1)
    await envoyer("pause", "fenetre")
    retenue.resolve()
    expect(await partie).toEqual([])
  })

  it("toutes les fenêtres suivent le même interrupteur, relu à la frappe", async () => {
    const dossier = creerDossier()
    const une = await ouvrirFenetre(creerProjet(), { dossier })
    const autre = await ouvrirFenetre(creerProjet(), { dossier })
    await envoyer("allumer", false)
    expect(await une.proposer("a.ts", "const a = |")).toEqual([])
    expect(await autre.proposer("a.ts", "const a = |")).toEqual([])
  })

  it("deux fenêtres qui écrivent en croisé ne perdent aucun choix, quoi qu'il s'écrive entre les deux", async () => {
    const Choix = await Reglages()
    const dossier = creerDossier()
    const une = new Choix(dossier)
    const autre = new Choix(dossier)
    await une.allumer(false)
    fs.writeFileSync(path.join(dossier, "autre-chose.json"), "{}")
    await autre.suspendre("1h")
    await une.ecarter(".md")
    await autre.ecarter("Dockerfile")
    for (const vue of [une, autre, new Choix(dossier)]) {
      expect(vue.allumee()).toBe(false)
      expect(vue.pause()?.jusqua).toBeGreaterThan(Date.now())
      expect(vue.ecartes()).toEqual([".md", "Dockerfile"])
    }
    expect(fs.readdirSync(dossier).sort()).toEqual(["autre-chose.json", FICHIER_DES_CHOIX])
  })

  it("absent vaut le réglage d'office ; abîmé vaut éteint, se voit, et se rallume", async () => {
    const { dossier, proposer } = await ouvrirFenetre(creerProjet())
    expect(await envoyer("lire")).toEqual(repondu(DEFAUT))
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    for (const [rang, abime] of ["{", "[]", '{"allumee":"oui"}', '{"pause":"demain"}', '{"ecartes":42}'].entries()) {
      fs.writeFileSync(choix(dossier), abime)
      expect(await envoyer("lire")).toEqual(repondu({ ...DEFAUT, allumee: false }))
      expect(await proposer("a.ts", `const b${rang} = |`)).toEqual([])
    }
    // Un autre choix n'y rallume rien.
    expect(await envoyer("ecarter", ".md")).toEqual(repondu({ ...DEFAUT, allumee: false, ecartes: [".md"] }))
    await envoyer("allumer", true)
    expect(await proposer("a.ts", "const c = |")).toEqual(["1"])
  })

  it("une écriture qui échoue garde l'ancien état et le dit", async () => {
    const { dossier } = await ouvrirFenetre(creerProjet())
    fs.chmodSync(dossier, 0o500)
    fermer(() => fs.chmodSync(dossier, 0o700))
    for (const [geste, valeur] of [
      ["allumer", false],
      ["pause", "10min"],
      ["ecarter", ".md"],
    ] as const)
      expect(await envoyer(geste, valeur)).toEqual(repondu({ ...DEFAUT, avis: "echec" }))
  })

  it("« md » sans point écarte le nom exact et l'extension", async () => {
    const { completes, proposer } = await ouvrirFenetre(creerProjet({ "lisez.md": "", md: "", amd: "" }))
    await envoyer("ecarter", "md")
    for (const fichier of ["lisez.md", "md", "amd"]) await proposer(fichier, "const a = |")
    expect(completes()).toEqual(["amd"])
  })

  it("à cent noms, la liste est dite pleine", async () => {
    const { dossier } = await ouvrirFenetre(creerProjet())
    const ecartes = Array.from({ length: 100 }, (_, rang) => `.e${rang}`)
    fs.writeFileSync(choix(dossier), JSON.stringify({ ecartes }))
    expect(await envoyer("ecarter", ".md")).toEqual(repondu({ ...DEFAUT, ecartes, avis: "pleine" }))
  })

  it("la page garde la saisie refusée et son explication jusqu'à la frappe suivante", async () => {
    const { apresGeste } = await import("../../../webview-ui/src/kua/completion-phrases")
    const { dossier } = await ouvrirFenetre(creerProjet())
    const recu = async (geste: string, valeur?: unknown) => apresGeste((await envoyer(geste, valeur))[0] as never)
    expect(await recu("ecarter", "a/b")).toEqual({ vider: false, avis: "refus" })
    // Une relecture périodique ne dit rien : l'explication reste.
    expect(await recu("lire")).toBeUndefined()
    expect(await recu("ecarter", ".md")).toEqual({ vider: true, avis: undefined })
    fs.chmodSync(dossier, 0o500)
    fermer(() => fs.chmodSync(dossier, 0o700))
    expect(await recu("ecarter", ".txt")).toEqual({ vider: false, avis: "echec" })
  })

  it("demandé à l'ouverture, l'onglet ne paraît pas tant que la complétion n'est pas annoncée", async () => {
    const { ongletCompletion } = await import("../../../webview-ui/src/kua/completion-phrases")
    expect(ongletCompletion(undefined, "completion")).toBe("cache")
    expect(ongletCompletion(undefined, "models")).toBe("absent")
    expect(ongletCompletion(false, "completion")).toBe("absent")
    expect(ongletCompletion(true, "models")).toBe("montre")
  })

  it("coupée pendant le délai de frappe : rien ne part, pas même le choix du modèle", async () => {
    const { moteur, scene, vus, proposer } = await ouvrirFenetre(creerProjet())
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    const vraie = globalThis.setTimeout
    const delai = Promise.withResolvers<() => void>()
    poser(globalThis, "setTimeout", (geste: () => void, duree?: number) =>
      duree === 100 ? void delai.resolve(geste) : vraie(geste, duree),
    )
    const controlee = Promise.withResolvers<void>()
    scene.surCommande = controlee.resolve
    const proposition = proposer("a.ts", "const b = |")
    const ecouler = await delai.promise
    await controlee.promise
    await envoyer("pause", "fenetre")
    ecouler()
    expect(await proposition).toEqual([])
    expect([moteur.demandes.length, vus.clients]).toEqual([1, 1])
  })

  it("coupée pendant l'attente d'une place : rien ne part, pas même le choix du modèle", async () => {
    const { moteur, vus, jusquaLEnvoi, frapper } = await ouvrirRetenue()
    await frapper("const a = |")
    await moteur.recues(1)
    const attend = await frapper("const b = |")
    await jusquaLEnvoi("const b = ")
    await envoyer("pause", "fenetre")
    moteur.rendre[0]!(suite("1"))
    expect(await attend.proposition).toEqual([])
    expect([moteur.demandes.length, vus.clients]).toEqual([1, 1])
  })

  it("une réponse arrivée pendant la pause n'est pas gardée : la position est redemandée ensuite", async () => {
    const { moteur, proposer } = await ouvrirFenetre(creerProjet())
    const retenue = Promise.withResolvers<void>()
    Object.assign(moteur.scene, { retenue: retenue.promise })
    const partie = proposer("a.ts", "const a = |")
    await moteur.recues(1)
    await envoyer("pause", "fenetre")
    retenue.resolve()
    await partie
    await envoyer("reprendre")
    expect(await proposer("a.ts", "const a = |")).toEqual(["1"])
    expect(moteur.demandes).toHaveLength(2)
  })

  it("une pause posée après la réponse, avant l'affichage, ne montre rien", async () => {
    const { enregistres, proposer } = await ouvrirFenetre(creerProjet())
    const fournisseur = enregistres[0]!.fournisseur as unknown as {
      fetchAndCacheSuggestion: (...args: unknown[]) => Promise<void>
    }
    const demander = fournisseur.fetchAndCacheSuggestion.bind(fournisseur)
    fournisseur.fetchAndCacheSuggestion = async (...args) => {
      await demander(...args)
      await envoyer("pause", "fenetre")
    }
    expect(await proposer("a.ts", "const a = |")).toEqual([])
  })

  it("les trois états se disent en mots simples, et seulement quand il y a lieu", async () => {
    const depart = Date.now()
    setSystemTime(new Date(depart))
    const possibles = [MODELE]
    const { moteur, proposer, reprises } = await ouvrirFenetre(creerProjet(), {
      acces: { pourCompletion: () => possibles },
    })
    const jusqua = depart + 10 * MINUTE
    for (const [statut, motif] of [
      [402, "limite"],
      [424, "ferme"],
    ] as const) {
      moteur.scene.repondre = refus(502, { erreur: "fournisseur", statut })
      await proposer("a.ts", `const x${statut} = |`)
      expect(await envoyer("lire")).toEqual(repondu({ ...DEFAUT, etat: { motif, jusqua } }))
      reprises["le compte change"]()
    }
    possibles.length = 0
    expect(await envoyer("lire")).toEqual(repondu({ ...DEFAUT, etat: { motif: "modele" } }))

    const { phraseEtat } = await import("../../../webview-ui/src/kua/completion-phrases")
    for (const langue of ["fr", "en"]) {
      const t = textesCompletion(langue)
      for (const cle of CLES_COMPLETION) expect(t(cle)).not.toMatch(/kua\.|Kilo|VS Code|autocompl|session|worktree/i)
      const phrases = [
        phraseEtat(t, langue, { motif: "limite", jusqua }),
        phraseEtat(t, langue, { motif: "ferme", jusqua }),
        phraseEtat(t, langue, { motif: "modele" }),
      ]
      expect(new Set(phrases).size).toBe(3)
      for (const phrase of phrases) expect(phrase).not.toMatch(/kua\.|{{|Kilo|VS Code|autocompl/i)
      for (const phrase of phrases.slice(0, 2)) expect(phrase).toMatch(/\d{1,2}:\d{2}/)
      expect(phraseEtat(t, langue, undefined)).toBeUndefined()
    }
  })

  it("un message invalide venu de la page est refusé et ne change rien", async () => {
    const { dossier } = await ouvrirFenetre(creerProjet())
    for (const [geste, valeur] of [
      ["effacer", undefined],
      ["allumer", "non"],
      ["pause", "2h"],
      ["ecarter", 3],
    ] as const)
      expect(await envoyer(geste, valeur)).toEqual([])
    for (const nom of ["", "  ", "..", "src/a.ts", "a\\b", "*.ts", "x".repeat(101)])
      expect(await envoyer("ecarter", nom)).toEqual(repondu({ ...DEFAUT, avis: "refus" }))
    expect(fs.readdirSync(dossier)).toEqual([])
  })
})
