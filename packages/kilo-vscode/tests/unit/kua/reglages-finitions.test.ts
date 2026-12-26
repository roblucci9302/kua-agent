// kua_change: essais de Kua. Les Réglages, petits défauts vus à l'écran : chemins courts, fichier mal écrit, serveur qui ne
// démarre pas, noms des boutons à icône, curseur, mots simples.
import { afterEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { cheminCourt } from "../../../src/kua/chemin"
import dictionnaireFr from "../../../webview-ui/src/context/language-dictionaries/fr"
import { erreurServeur } from "../../../webview-ui/src/kua/serveur"
import { modeleKua, texteKua } from "../../../webview-ui/src/kua/textes"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"

// vscode est remplacé par le préchargement commun (tests/setup/vscode-mock.ts).
const { KiloProvider } = await import("../../../src/KiloProvider")

const racine = path.resolve(import.meta.dir, "../../..")
const lire = (fichier: string) => fs.readFileSync(path.join(racine, fichier), "utf8")

const { getConfiguration, openTextDocument } = vscode.workspace
const { showWarningMessage, showTextDocument, createOutputChannel } = vscode.window

afterEach(() => {
  Object.assign(vscode.workspace, { getConfiguration, openTextDocument })
  Object.assign(vscode.window, { showWarningMessage, showTextDocument, createOutputChannel })
})

type Avertissement = { path: string; message: string; detail?: string }

/** Ouvre un panneau face à un moteur qui rend ces avertissements ; l'utilisateur clique sur le premier bouton. */
async function ouvrir(langue: string, liste: Avertissement[]) {
  const vus = { annonces: [] as string[], boutons: [] as string[], ouverts: [] as string[], details: "" }
  Object.assign(vscode.workspace, {
    getConfiguration: () => ({ get: (cle: string) => (cle === "language" ? langue : undefined) }),
    openTextDocument: async (uri: { fsPath: string }) => {
      vus.ouverts.push(uri.fsPath)
      return { uri }
    },
  })
  Object.assign(vscode.window, {
    showWarningMessage: async (texte: string, ...boutons: string[]) => {
      vus.annonces.push(texte)
      vus.boutons.push(...boutons)
      return boutons[0]
    },
    showTextDocument: async () => {},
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
  }) as unknown as { checkConfigWarnings: (origine: string) => Promise<void> }
  await panneau.checkConfigWarnings("essai")
  return vus
}

/** Comme le moteur : la phrase de `toWarning`, et le détail, qui recopie tout le fichier. */
const casse = (fichier: string): Avertissement => ({
  path: fichier,
  message: `Config file at ${fichier} is not valid JSON(C)`,
  detail: '--- JSONC Input ---\n{ "cle": "SECRET-DU-FICHIER",\n--- Errors ---',
})

const anglais: Record<string, string> = { ...appEn, ...uiEn, ...kiloEn }
const francais = dictionnaireFr(anglais)

describe("kua reglages : serveurs et textes", () => {
  it("un chemin se lit depuis le projet, sinon depuis le dossier personnel, sinon en entier", () => {
    expect(cheminCourt("/projet/.kilo/mcp.json", "/projet")).toBe(".kilo/mcp.json")
    expect(cheminCourt("/private/var/x/projet/a.json", "/var/x/projet/")).toBe("a.json")
    expect(cheminCourt("/Users/moi/.config/kua/kilo.jsonc", "/projet")).toBe("~/.config/kua/kilo.jsonc")
    expect(cheminCourt("/maison/a.json", "/projet", "/maison")).toBe("~/a.json")
    expect(cheminCourt("/projet-voisin/a.json", "/projet")).toBe("/projet-voisin/a.json")
    expect(cheminCourt("/Users/Shared/a.json", "")).toBe("/Users/Shared/a.json")
  })

  it("la phrase du moteur sur un fichier mal écrit est bien celle qui est reconnue", () => {
    expect(lire("../opencode/src/kilocode/config/config.ts")).toContain(
      "message: `Config file at ${err.data.path} is not valid JSON(C)`",
    )
  })

  it("un fichier mal écrit : quel fichier, ignoré, comment en sortir, un bouton, jamais le contenu", async () => {
    for (const [langue, ignore, sortir, bouton] of [
      ["fr", "l'ignore", "Recharger", "Ouvrir le fichier"],
      ["en", "ignores it", "Reload", "Open the file"],
    ] as const) {
      const vu = await ouvrir(langue, [casse("/projet/.kilo/kilo.jsonc")])
      expect(vu.annonces).toHaveLength(1)
      for (const mot of [".kilo/kilo.jsonc", ignore, sortir]) expect(vu.annonces[0]).toContain(mot)
      expect(vu.annonces[0]).not.toContain("/projet/")
      expect(vu.annonces[0]).not.toContain("not valid")
      expect(vu.annonces[0]).not.toContain("Config")
      expect(vu.boutons).toEqual([bouton])
      expect(vu.ouverts).toEqual(["/projet/.kilo/kilo.jsonc"])
      expect(vu.annonces[0] + vu.details).not.toContain("SECRET-DU-FICHIER")
    }
  })

  it("un fichier mal écrit chez l'utilisateur, avec d'autres avis : « ~/ », et le contenu reste hors des détails", async () => {
    const chez = path.join(os.homedir(), ".config", "kua", "kilo.jsonc")
    const vu = await ouvrir("fr", [casse(chez), casse("/projet/kilo.json"), { path: "/projet", message: "Unknown key" }])
    expect(vu.annonces[0]).toContain("~/.config/kua/kilo.jsonc")
    expect(vu.boutons).toEqual(["Ouvrir le fichier", "Voir les détails"])
    expect(vu.details).not.toContain("SECRET-DU-FICHIER")
  })

  it("un programme introuvable se dit en clair ; une autre cause garde son détail après une phrase", () => {
    const absent = 'Executable not found in $PATH: "outil-absent"'
    for (const [langue, mot] of [
      ["fr", "introuvable"],
      ["en", "was not found"],
    ] as const) {
      const dit = erreurServeur(absent, langue)
      expect(dit).toContain(mot)
      expect(dit).toContain("outil-absent")
      expect(dit).not.toContain("$PATH")
    }
    expect(erreurServeur("ENOENT: no such file or directory, posix_spawn '/a/outil'", "fr")).toContain("introuvable")
    expect(erreurServeur("Connection closed", "fr")).toMatch(/^Ce serveur n'a pas pu .+ Connection closed$/)
    expect(erreurServeur("Connection closed", "en")).toMatch(/^This server could not .+ Connection closed$/)
    expect(erreurServeur(undefined, "fr")).toBeUndefined()
  })

  it("les champs d'une nouvelle variable sont nommés dans la langue", () => {
    expect([texteKua("fr", "kua.serveur.cle"), texteKua("fr", "kua.serveur.valeur")]).toEqual(["NOM", "valeur"])
    expect([texteKua("en", "kua.serveur.cle"), texteKua("en", "kua.serveur.valeur")]).toEqual(["NAME", "value"])
    expect(lire("webview-ui/src/components/settings/McpEditView.tsx")).not.toMatch(/placeholder="(KEY|value)"/)
  })

  it("aucun bouton à croix des Réglages ne se lit « close »", () => {
    const dossier = "webview-ui/src/components/settings"
    const sans: string[] = []
    let vus = 0
    for (const nom of fs.readdirSync(path.join(racine, dossier)).filter((un) => un.endsWith(".tsx"))) {
      for (const balise of lire(`${dossier}/${nom}`).split("<IconButton").slice(1)) {
        const dedans = balise.slice(0, balise.indexOf("/>"))
        if (!dedans.includes('icon="close"')) continue
        vus += 1
        if (!dedans.includes("aria-label")) sans.push(nom)
      }
    }
    expect(vus).toBeGreaterThanOrEqual(14)
    expect(sans).toEqual([])
  })

  it("le curseur de la taille du texte prend les couleurs du thème", () => {
    expect(lire("webview-ui/src/styles/settings.css")).toMatch(
      /\.settings-font-size-control\s*\{[^}]*input\s*\{[^}]*accent-color:\s*var\(--vscode-button-background\)/,
    )
  })

  it("en français, les Réglages ne disent ni « config », ni « prompt », ni « token »", () => {
    const cles = Object.keys(francais).filter((cle) => cle.startsWith("settings."))
    expect(cles.length).toBeGreaterThan(400)
    const fautifs = cles.flatMap((cle) => {
      const texte = modeleKua("fr", cle, francais, anglais)?.replace(/\{\{[^}]*\}\}/g, " ") ?? ""
      return /(?<![\p{L}])(prompts?|tokens?|config (locale|globale))(?![\p{L}])/iu.test(texte) ? [`${cle} : ${texte}`] : []
    })
    expect(fautifs).toEqual([])
    expect(modeleKua("fr", "settings.openLocalConfig", francais, anglais)).toBe("Réglages de ce projet")
    expect(modeleKua("fr", "settings.openGlobalConfig", francais, anglais)).toBe("Mes réglages")
    expect(modeleKua("fr", "settings.agentBehaviour.mcpEmpty", francais, anglais)).toContain("Mes réglages")
    expect(modeleKua("en", "settings.openLocalConfig", anglais, anglais)).toBe(anglais["settings.openLocalConfig"])
  })
})
