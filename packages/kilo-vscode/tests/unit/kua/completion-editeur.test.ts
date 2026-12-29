// kua_change: essais de Kua (« la complétion pendant la frappe »), côté éditeur : ce qui part, ce qui ne part jamais, et ce qui
// paraît au curseur. Couture : `registerAutocompleteProvider`, puis le fournisseur de texte grisé qu'il donne à l'éditeur, sur
// un vrai dossier, face à un faux moteur qui écoute sur cette machine. Un refus se lit au journal de ce moteur : vide.
// Chaque refus a son témoin, dans la même fenêtre : un fichier ordinaire dont la demande part.
import { afterEach, describe, expect, it, setSystemTime } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import * as duMoteur from "../../../../opencode/src/kua/secrets"
import * as deLEditeur from "../../../src/kua/completion-secrets"
import { registerAutocompleteProvider } from "../../../src/services/autocomplete"
import { buildAutocompleteSettingsMessage } from "../../../src/services/autocomplete/settings"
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

type Demande = { methode: string; chemin: string; autorisation: string; dossier: string; corps: Record<string, unknown> }
const suite = (texte: string) => () => Response.json({ texte })
const refus = (statut: number, corps: object) => () => Response.json(corps, { status: statut })

/** `scene.retenue` : ce que ses réponses attendent ; `scene.arrivee` : appelée à chaque demande reçue. */
function fauxMoteur() {
  const demandes: Demande[] = []
  const scene: { repondre: () => Response; retenue?: Promise<void>; arrivee?: () => void } = { repondre: suite("1") }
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
      await scene.retenue
      return scene.repondre()
    },
  })
  const couper = () => void serveur.stop(true)
  fermer(couper)
  return { demandes, scene, couper, adresse: `http://127.0.0.1:${serveur.port}` }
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
  }: { variable?: string | null; acces?: { pourCompletion?: () => string[] } } = {},
) {
  const moteur = fauxMoteur()
  const scene: { petit?: string; surCommande?: () => void } = {}
  const enregistres: { selecteur: unknown; fournisseur: Fournisseur }[] = []
  const commandes = new Map<string, () => unknown>()
  const vus = { barres: 0, mesures: 0, kilo: 0, pressePapiers: 0, corrections: 0, abonnements: 0, messages: [] as unknown[] }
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

  const abonner = () => {
    vus.abonnements++
    return () => {}
  }
  const client = {
    config: { get: async () => ({ data: { small_model: scene.petit } }) },
    get kilo() {
      vus.kilo++
      return { profile: async () => ({ data: { balance: { balance: 5 } } }) }
    },
  }
  const connexion = {
    kuaAcces: acces,
    getConnectionState: () => "connected",
    getServerConfig: () => ({ baseUrl: moteur.adresse, password: MOT_DE_PASSE }),
    getClientAsync: async () => client,
    onStateChange: abonner,
    onEventFiltered: abonner,
  }
  const contexte = { subscriptions: [] as { dispose: () => void }[], globalState: { get: () => undefined, update: async () => {} } }
  fermer(() => {
    for (const inscrit of contexte.subscriptions) inscrit.dispose()
  })
  await registerAutocompleteProvider(contexte as never, connexion as never)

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
  return { moteur, scene, vus, suivis, enregistres, commandes, contexte, demander, proposer, completes }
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
    const acces = await lire(FORT, BAVARD, SANS_REFLEXION, eco("eco-1"), eco("eco-2"))
    const { moteur, scene, proposer } = await ouvrirFenetre(creerProjet(), { acces })
    for (const [rang, petit] of ["kua/qwen/fort-1", "kua/qwen/eco-bavard", "ailleurs/x", undefined].entries()) {
      scene.petit = petit
      expect(await proposer("a.ts", `const a${rang} = |`)).toEqual(["1"])
    }
    expect(moteur.demandes.map(({ corps }) => corps.modele)).toEqual(Array(4).fill("kua/qwen/eco-1"))
  })

  it("sans aucun modèle qui convienne, rien ne part", async () => {
    const acces = await lire(FORT, BAVARD, SANS_REFLEXION)
    const { moteur, scene, proposer } = await ouvrirFenetre(creerProjet(), { acces })
    for (const petit of ["kua/qwen/fort-1", "kua/qwen/eco-bavard", "kua/qwen/eco-simple"]) {
      scene.petit = petit
      expect(await proposer("a.ts", "const a = |")).toEqual([])
    }
    expect(moteur.demandes).toEqual([])
  })

  it("limite atteinte : silence, puis un nouvel essai après cinq minutes, sans rien demander au service de Kilo", async () => {
    const { moteur, vus, proposer } = await ouvrirFenetre(creerProjet())
    moteur.scene.repondre = refus(502, { erreur: "fournisseur", statut: 402 })
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    moteur.scene.repondre = suite("1")
    expect(await proposer("a.ts", "const b = |")).toEqual([])
    expect(moteur.demandes).toHaveLength(1)
    setSystemTime(new Date(Date.now() + 5 * MINUTE + SECONDE))
    expect(await proposer("a.ts", "const c = |")).toEqual(["1"])
    expect(moteur.demandes).toHaveLength(2)
    expect(vus).toMatchObject({ kilo: 0, messages: [] })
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

  it("un fichier que le moteur refuse ne fait pas taire les autres", async () => {
    const { moteur, proposer } = await ouvrirFenetre(creerProjet({ "b.ts": "" }))
    moteur.scene.repondre = refus(403, { erreur: "secrets" })
    expect(await proposer("a.ts", "const a = |")).toEqual([])
    moteur.scene.repondre = suite("1")
    expect(await proposer("b.ts", "const b = |")).toEqual(["1"])
    expect(moteur.demandes).toHaveLength(2)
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
