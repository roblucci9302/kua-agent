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

  it("un serveur du projet qui n'a pas démarré dit pourquoi, en français et en anglais ; les autres erreurs ne changent pas", () => {
    const cas = [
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
    expect(erreurServeur("Connection closed", "fr")).toBe("Connection closed")
    expect(erreurServeur(undefined, "fr")).toBeUndefined()
  })
})
