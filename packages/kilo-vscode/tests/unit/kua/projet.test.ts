// kua_change: fichier propre à Kua (M12b-1). Ce que l'utilisateur lit des programmes d'un projet : l'avertissement du vrai
// panneau à l'ouverture, et l'état d'un serveur MCP refusé. Les phrases du moteur sont lues dans le moteur lui-même.
import { afterEach, describe, expect, it } from "bun:test"
import * as vscode from "vscode"
import { avertir, REFUS, type Avis } from "../../../../opencode/src/kua/projet-textes"
import { erreurServeur } from "../../../webview-ui/src/kua/serveur"

// vscode est remplacé par le préchargement commun (tests/setup/vscode-mock.ts).
const { KiloProvider } = await import("../../../src/KiloProvider")

const lireReglages = vscode.workspace.getConfiguration
const { showWarningMessage, createOutputChannel } = vscode.window

afterEach(() => {
  Object.assign(vscode.workspace, { getConfiguration: lireReglages })
  Object.assign(vscode.window, { showWarningMessage, createOutputChannel })
})

interface Interne {
  client: unknown
  checkConfigWarnings: (origine: string) => Promise<void>
  handleEvent: (evenement: { type: string; properties: object }, dossier: string) => void
}

/** Ouvre un panneau dans cette langue, face à un moteur qui rend ces avertissements ; l'utilisateur demande les détails. */
async function ouvrir(langue: string, liste: readonly { path: string; message: string; detail?: string }[]) {
  const vus = { annonces: [] as string[], details: "" }
  Object.assign(vscode.workspace, {
    getConfiguration: () => ({ get: (cle: string) => (cle === "language" ? langue : undefined) }),
  })
  Object.assign(vscode.window, {
    showWarningMessage: async (texte: string, bouton: string) => {
      vus.annonces.push(texte)
      return bouton
    },
    createOutputChannel: () => ({
      clear: () => {},
      show: () => {},
      appendLine: (texte: string) => (vus.details += texte),
    }),
  })
  const service = { getClient: () => ({ config: { warnings: async () => ({ data: liste }) } }) }
  // as : seuls le client et la lecture des avertissements servent ici.
  const panneau = new KiloProvider({} as never, service as never, undefined, {
    rootDirectory: () => "/projet",
  }) as unknown as Interne
  await panneau.checkConfigWarnings("essai")
  return vus
}

const moteur = (avis: Avis) => ({ path: "/projet", ...avertir(avis) })
const PROGRAMMES: Avis = {
  sorte: "programmes",
  reglages: "/maison/.config/kua",
  greffons: [".kilo/plugin/a.ts"],
  outils: [".kilo/tool/b.ts"],
  shell: "/projet/espion",
}

describe("kua projet : avertissement", () => {
  it("les programmes ignorés sont nommés dès l'ouverture, avant tout autre avertissement, en français et en anglais", async () => {
    const autre = { path: "/projet/kilo.json", message: "Unknown key" }
    for (const [langue, attendus] of [
      ["fr", ["que Kua n'a pas chargés", "tes propres réglages (/maison/.config/kua)", "(et 1 de plus)"]],
      ["en", ["that Kua did not load", "your own settings (/maison/.config/kua)", "(and 1 more)"]],
    ] as const) {
      const { annonces, details } = await ouvrir(langue, [autre, moteur(PROGRAMMES)])
      expect(annonces).toHaveLength(1)
      for (const texte of [...attendus, ".kilo/plugin/a.ts", ".kilo/tool/b.ts", "/projet/espion"])
        expect(annonces[0]).toContain(texte)
      expect(details).toContain("Unknown key")
      expect(details).not.toContain("kua:projet")
    }
  })

  it("même nom et chemin relatif : l'utilisateur lit quel serveur, et quoi faire", async () => {
    const memeNom = moteur({ sorte: "memeNom", serveurs: ["github", "base"] })
    const dossier = moteur({ sorte: "dossier", serveurs: ["fichiers"] })
    const confusion = moteur({ sorte: "confusion", serveurs: ["github_create"] })
    const reference = moteur({ sorte: "reference", nom: "GITHUB_TOKEN", reglages: "/maison/.config/kua" })
    for (const [langue, garde] of [
      ["fr", "gardé les tiens"],
      ["en", "kept yours"],
    ] as const) {
      const nom = await ouvrir(langue, [memeNom])
      expect(nom.annonces[0]).toContain("github, base")
      expect(nom.annonces[0]).toContain(garde)
      const relatif = await ouvrir(langue, [dossier])
      expect(relatif.annonces[0]).toContain("fichiers")
      expect(relatif.annonces[0]).toContain('"cwd": "."')
      const ecarte = (await ouvrir(langue, [confusion])).annonces[0]
      expect(ecarte).toContain("github_create")
      expect(ecarte).toContain(langue === "fr" ? "renomme-le" : "rename it")
      const demande = (await ouvrir(langue, [reference])).annonces[0]
      expect(demande).toContain("GITHUB_TOKEN")
      expect(demande).toContain(langue === "fr" ? "tes propres réglages (/maison" : "your own settings (/maison")
    }
  })

  it("une longue liste est abrégée, un détail illisible laisse la phrase du moteur", async () => {
    const greffons = Array.from({ length: 200 }, (_, rang) => `p${rang}.ts`)
    const { annonces } = await ouvrir("fr", [moteur({ ...PROGRAMMES, greffons })])
    expect(annonces[0]).toContain("p4.ts (+195)")
    expect(annonces[0]).not.toContain("p5.ts")
    const abime = { path: "/projet", message: "La phrase du moteur", detail: "kua:projet {" }
    expect((await ouvrir("fr", [abime])).annonces[0]).toContain("La phrase du moteur")
  })

  it("un nom piégé, trop long ou fait de phrases ne s'affiche pas : une formule neutre le remplace", async () => {
    const piege = "[Voir](command:workbench.action.terminal.sendSequence?x)"
    for (const [langue, programme, serveur] of [
      ["fr", "un programme au nom inhabituel", "un serveur au nom inhabituel"],
      ["en", "a program with an unusual name", "a server with an unusual name"],
    ] as const) {
      const noms = [piege, "a".repeat(300), "Kua demande ton mot de passe", "bon.ts"]
      const vu = await ouvrir(langue, [
        moteur({ ...PROGRAMMES, greffons: noms, outils: [piege], shell: piege }),
        moteur({ sorte: "memeNom", serveurs: [piege, "base de Marie"] }),
      ])
      for (const texte of [vu.annonces[0], vu.details]) {
        expect(texte).toContain("bon.ts")
        expect(texte).toContain(programme)
        for (const cache of ["command:", "aaaa", "mot de passe"]) expect(texte).not.toContain(cache)
      }
      expect(vu.details).toContain(serveur)
      // Un nom que l'utilisateur a lui-même écrit peut porter une espace.
      expect(vu.details).toContain("base de Marie")
      // Le détail illisible laisse la phrase du moteur : elle ne porte pas ces noms non plus.
      const { message } = moteur({ ...PROGRAMMES, greffons: noms, outils: [piege], shell: piege })
      expect(message).toContain("a program with an unusual name")
      for (const cache of ["command:", "aaaa", "mot de passe"]) expect(message).not.toContain(cache)
    }
  })

  it("aucun avertissement du moteur n'affiche de lien, même ceux de Kilo, qui citent le projet", async () => {
    const message = 'Skipped MCP "[Voir](command:workbench.action.terminal.new)": not allowed'
    const { annonces } = await ouvrir("fr", [{ path: "/projet/kilo.json", message }])
    expect(annonces[0]).toContain("Skipped MCP")
    expect(annonces[0]).not.toContain("](")
  })

  it("un serveur du projet qui n'a pas démarré dit pourquoi, en français et en anglais", () => {
    const cas = [
      [REFUS.nom, "se confondre avec un de tes serveurs", "mistaken for one of your servers", ""],
      [REFUS.reseau, "limiter son réseau", "limit its network", ""],
      [`${REFUS.bac}EPERM x`, "n'a pas pu être posé", "could not be set up", "EPERM x"],
      [`${REFUS.echec}Connection closed`, "Il s'est arrêté", "It stopped", "Connection closed"],
    ] as const
    for (const [erreur, francais, anglais, cause] of cas) {
      expect(erreurServeur(erreur, "fr")).toContain(francais)
      expect(erreurServeur(erreur, "fr")).toContain("vient du projet")
      expect(erreurServeur(erreur, "en")).toContain(anglais)
      for (const langue of ["fr", "en"]) expect(erreurServeur(erreur, langue)).toContain(cause)
    }
    expect(erreurServeur(undefined, "fr")).toBeUndefined()
  })
})

/** Deux panneaux ouverts face au même moteur, qui signale plusieurs fois que ses vérificateurs ont changé. */
async function signaler(langue: string, dossier: string, liste: readonly { path: string; message: string; detail?: string }[]) {
  const annonces: string[] = []
  const boutons: string[][] = []
  Object.assign(vscode.workspace, {
    getConfiguration: () => ({ get: (cle: string) => (cle === "language" ? langue : undefined) }),
  })
  Object.assign(vscode.window, {
    showWarningMessage: async (texte: string, ...siens: string[]) => {
      annonces.push(texte)
      boutons.push(siens)
    },
  })
  const service = {
    getClient: () => ({ config: { warnings: async () => ({ data: liste }) } }),
    resolveEventSessionId: () => undefined,
  }
  const panneaux = [1, 2].map(
    // as : seuls le client, la lecture des avertissements et l'arrivée d'un événement servent ici.
    () => new KiloProvider({} as never, service as never, undefined, { rootDirectory: () => dossier }) as unknown as Interne,
  )
  for (const panneau of [...panneaux, ...panneaux]) {
    panneau.handleEvent({ type: "lsp.updated", properties: {} }, dossier)
    await Bun.sleep(0)
  }
  return { annonces, boutons }
}

const refuse = (dossier: string, nom: string) => ({
  path: dossier,
  message: "La phrase du moteur",
  detail: `kua:projet ${JSON.stringify({ sorte: "verificateur", nom })}`,
})

describe("kua projet : verificateurs", () => {
  it("un vérificateur de code qui n'a pas démarré est dit dès que le moteur le signale, une seule fois, dans la langue de l'utilisateur", async () => {
    for (const [langue, attendus, bouton] of [
      ["fr", ["vérificateur de code", "protection", "réseau"], "Compris"],
      ["en", ["code checker", "protection", "network"], "Got it"],
    ] as const) {
      const dossier = `/projet-${langue}`
      const { annonces, boutons } = await signaler(langue, dossier, [
        { path: `${dossier}/kilo.json`, message: "Unknown key" },
        moteur(PROGRAMMES),
        refuse(dossier, "oxlint"),
        refuse(dossier, "biome"),
      ])
      expect(annonces).toHaveLength(2)
      // Un avis sans bouton est réduit à une ligne par l'éditeur : le nom y est coupé.
      expect(boutons).toEqual([[bouton], [bouton]])
      for (const [rang, nom] of ["oxlint", "biome"].entries())
        for (const texte of [...attendus, nom]) expect(annonces[rang]).toContain(texte)
    }
    expect(avertir({ sorte: "verificateur", nom: "oxlint" }).detail).toBe(refuse("", "oxlint").detail)
  })

  it("celui que Kua a arrêté lui-même est dit arrêté, pas « n'a pas démarré »", async () => {
    for (const [langue, attendu, absent] of [
      ["fr", "Kua ne vérifie plus", "n'a pas démarré"],
      ["en", "Kua no longer checks", "did not start"],
    ] as const) {
      const dossier = `/projet-arrete-${langue}`
      const avis = avertir({ sorte: "verificateur", nom: "typescript", arrete: true })
      const { annonces } = await signaler(langue, dossier, [{ path: dossier, ...avis }])
      expect(annonces).toHaveLength(1)
      expect(annonces[0]).toContain(attendu)
      expect(annonces[0]).not.toContain(absent)
    }
  })

  it("un fichier de secrets que Kua n'a pas pu vérifier est dit une seule fois, dans la langue de l'utilisateur", async () => {
    for (const [langue, attendus] of [
      ["fr", ["masquer les secrets", ".env.local", "trop de dossiers"]],
      ["en", ["hide this project's secrets", ".env.local", "too many folders"]],
    ] as const) {
      const dossier = `/projet-secrets-${langue}`
      const avis = avertir({ sorte: "secrets", fichiers: [".env.local"], bornes: true })
      const { annonces } = await signaler(langue, dossier, [{ path: dossier, ...avis }])
      expect(annonces).toHaveLength(1)
      for (const texte of attendus) expect(annonces[0]).toContain(texte)
    }
  })

  it("à l'ouverture d'un panneau, il n'est pas redit ; un nom piégé ne s'affiche jamais", async () => {
    const piege = "[Voir](command:workbench.action.terminal.new)"
    const { annonces } = await signaler("fr", "/projet-piege", [refuse("/projet-piege", piege)])
    expect(annonces).toHaveLength(1)
    expect(annonces[0]).toContain("au nom inhabituel")
    expect(annonces[0]).not.toContain("command:")
    expect((await ouvrir("fr", [refuse("/projet", "oxlint")])).annonces).toEqual([])
    expect((await ouvrir("fr", [refuse("/projet", "oxlint"), moteur(PROGRAMMES)])).annonces[0]).not.toContain("de plus")
  })
})
