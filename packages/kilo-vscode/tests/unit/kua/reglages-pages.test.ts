// kua_change: essais de Kua (« Réglages propres ») : les pages des Réglages ne montrent ni ce que Kua n'a pas
// (télémétrie, catalogue), ni le nom d'un autre produit, ni d'anglais dans la page française.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { deriveSettingsEntries } from "../../../webview-ui/src/components/settings/settings-search"
import dictionnaireFr from "../../../webview-ui/src/context/language-dictionaries/fr"
import { modeleKua } from "../../../webview-ui/src/kua/textes"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"
import { jouerCarte } from "./decor-carte"

const racine = path.resolve(import.meta.dir, "../../..")
const depot = path.resolve(racine, "../..")
const lire = (fichier: string) => fs.readFileSync(path.join(depot, fichier), "utf8")

const anglais: Record<string, string> = { ...appEn, ...uiEn, ...kiloEn }
const francais = dictionnaireFr(anglais)
const fr = (cle: string) => modeleKua("fr", cle, francais, anglais)
const en = (cle: string) => modeleKua("en", cle, anglais, anglais)

// Le vrai menu des modèles demande plus de contextes : sa doublure, comme dans siens.test.ts.
const menus = { modules: /shared\/(ModelSelector|ThinkingSelector)$/, par: "doublure-choix" }
const page = (cas: string) => jouerCarte("reglages-pages", [cas], {}, menus)

describe("kua pages de Réglages", () => {
  it("à propos : ni télémétrie ni « CLI », et l'export porte le nom de Kua", async () => {
    await page("a-propos")
  }, 60_000)

  it("la recherche ne mène plus à la télémétrie", () => {
    const cles = deriveSettingsEntries(Object.keys(anglais)).map((entree) => entree.titleKey)
    expect(cles).toContain("settings.aboutKiloCode.resetSettings.title")
    expect(cles).not.toContain("settings.aboutKiloCode.telemetry.title")
  })

  it("agents : sans catalogue ni agent retiré, en français, l'agent réellement employé montré", async () => {
    await page("agents")
  }, 60_000)

  it("un agent retiré que l'utilisateur a choisi reste montré", async () => {
    await page("agents-choisi")
  }, 60_000)

  it("serveurs MCP : ni catalogue ni nom de fichier d'un autre produit", async () => {
    await page("serveurs")
  }, 60_000)

  it("flux de travail : le fichier de réglages de Kua, sans « opencode »", async () => {
    await page("commandes")
  }, 60_000)

  it("compétences : ni catalogue ni « e.g. »", async () => {
    await page("competences")
  }, 60_000)

  it("recherche web : offerte d'origine, l'interrupteur se montre allumé ; coupée, éteint", async () => {
    await page("recherche-web")
  }, 60_000)

  it("approbation automatique : les outils ont un nom français", async () => {
    await page("autorisations")
  }, 60_000)

  it("modèles : pas de ligne pour l'agent retiré, et la dictée a sa place", async () => {
    await page("modeles")
  }, 60_000)

  it("points de contrôle : le bouton de nettoyage a sa place", async () => {
    await page("nettoyage")
  }, 60_000)

  it("contexte : en français", async () => {
    await page("contexte")
  }, 60_000)

  it("la colonne étroite laisse entier ce qui le demande", () => {
    const style = lire("packages/kilo-vscode/webview-ui/src/styles/settings.css")
    expect(style).toMatch(/\[data-slot="settings-row-input"\]:has\(\[data-kua="entier"\]\)\s*\{[^}]*max-width:\s*100%/)
  })

  it("un mot par chose : aucun texte français ne dit « paramètre »", () => {
    const fautifs = Object.keys(francais).flatMap((cle) => {
      const texte = fr(cle) ?? ""
      return /param[èe]tre/i.test(texte) ? [`${cle} : ${texte}`] : []
    })
    expect(fautifs).toEqual([])
    expect(fr("sidebar.settings")).toBe("Réglages")
  })

  it("plus d'anglais dans les textes français signalés, et l'anglais reste correct", () => {
    expect(fr("settings.commitMessage.title")).toBe("Messages de commit")
    expect(en("settings.commitMessage.title")).toBe("Commit Message")
    expect(fr("settings.browser.headless.title")).toBe("Navigateur invisible")
    expect(en("settings.browser.headless.title")).toBe("Headless Mode")
    expect(en("settings.agentBehaviour.sharedAgentBoard.title")).toBe("Shared agent board")
    expect(en("settings.aboutKiloCode.cliServer")).toBe("Kua engine")
    expect(en("kua.outil.bash")).toBe("Bash")
    expect(en("kua.exemple")).toBe("e.g. {{valeur}}")
    for (const cle of [
      "settings.context.memory.status.enabledTokens",
      "settings.commitMessage.language.sync",
      "settings.commitMessage.override.description",
      "settings.saveBar.unconfirmedWrite",
      "settings.saveBar.unconfirmedSave",
      "settings.agentBehaviour.addMcp.command.placeholder",
      "settings.agentBehaviour.addMcp.url.placeholder",
      "settings.agentBehaviour.addMcp.args.placeholder",
    ])
      expect(fr(cle), cle).not.toMatch(/Enabled|stored|e\.g\.|\bUI\b|extension|conventional|commit message\b/)
  })

  it("chaque agent fourni a sa description traduite, tirée du moteur", async () => {
    const { ORIGINES, descriptionAgent } = await import("../../../webview-ui/src/kua/agents-fournis")
    const moteur = lire("packages/opencode/src/agent/agent.ts") + lire("packages/opencode/src/kilocode/agent/index.ts")
    expect(Object.keys(ORIGINES).sort()).toEqual(["ask", "code", "debug", "explore", "general", "orchestrator", "plan"])
    for (const [nom, origine] of Object.entries(ORIGINES)) {
      // « explore » : le moteur ajoute à la phrase d'OpenCode la limite de Kilo.
      for (const morceau of origine.split(/(?= Bash is limited)/)) expect(moteur, nom).toContain(morceau.trim())
      const agent = { name: nom, native: true, description: origine }
      expect(descriptionAgent((cle) => fr(cle) ?? cle, agent)).not.toBe(origine)
      expect(descriptionAgent((cle) => en(cle) ?? cle, agent)).toBe(origine)
      expect(descriptionAgent((cle) => fr(cle) ?? cle, { ...agent, native: false })).toBe(origine)
      expect(descriptionAgent((cle) => fr(cle) ?? cle, { ...agent, description: "La mienne" })).toBe("La mienne")
    }
  })

  it("le manifeste construit n'offre plus le catalogue, et ses boutons parlent la langue de l'éditeur", () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-reglages-"))
    try {
      const fichier = path.join(dossier, "package.json")
      fs.copyFileSync(path.join(racine, "package.json"), fichier)
      const script = path.join(depot, "kua/barre-agent.ts")
      expect(Bun.spawnSync([process.execPath, script, fichier]).exitCode).toBe(0)
      type Entree = { command: string; when?: string; title?: string }
      const construit = JSON.parse(fs.readFileSync(fichier, "utf8")) as {
        contributes: { commands: Entree[]; menus: Record<string, Entree[]> }
      }
      const menus = construit.contributes.menus
      const catalogue = /marketplaceButtonClicked$/
      for (const [menu, entrees] of Object.entries(menus))
        for (const entree of entrees.filter((un) => catalogue.test(un.command)))
          expect([menu, entree.when]).toEqual(["commandPalette", "false"])
      expect(menus.commandPalette!.filter((un) => catalogue.test(un.command)).length).toBe(2)
      const titre = construit.contributes.commands.find((un) => un.command.endsWith("sidebarTitle.settingsButtonClicked"))
      expect(titre?.title).toBe("%kua.titre.settingsButtonClicked%")
      const textes = (nom: string) => JSON.parse(fs.readFileSync(path.join(dossier, nom), "utf8")) as Record<string, string>
      expect(textes("package.nls.json")["kua.titre.settingsButtonClicked"]).toBe("Settings")
      expect(textes("package.nls.fr.json")["kua.titre.settingsButtonClicked"]).toBe("Réglages")
      expect(textes("package.nls.fr.json")["kua.titre.generateTerminalCommand"]).toBe("Écrire une commande de terminal")
      expect(textes("package.nls.fr.json")["kua.titre.generateCommitMessage"]).toBe("Écrire le message de commit")
      expect(Object.keys(textes("package.nls.fr.json"))).toEqual(Object.keys(textes("package.nls.json")))
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true })
    }
  })

  it("un bouton plein et un interrupteur allumé se lisent, en clair comme en sombre", () => {
    const css = (fichier: string) => lire(`packages/kilo-ui/src/${fichier}`)
    const variables = (texte: string) =>
      Object.fromEntries([...texte.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((un) => [un[1]!, un[2]!.trim()]))
    const [clair, sombre] = css("styles/kua/kua-tokens.css").split("\nbody.vscode-dark,")
    const pont = variables(css("styles/kua/kua-kilo-ui.css"))
    const themes = {
      clair: { ...pont, ...variables(clair!) },
      sombre: { ...pont, ...variables(clair!), ...variables(sombre!.split("\n}")[0]!) },
    }
    /** La valeur de cette propriété dans la règle qui commence là. */
    const valeur = (fichier: string, regle: string, propriete: string) => {
      const corps = css(fichier).split(`${regle} {`)[1]!.split("}")[0]!
      return new RegExp(`(?:^|\\s)${propriete}:\\s*([^;]+);`).exec(corps)![1]!
    }
    const couleur = (lue: string, theme: Record<string, string>): string => {
      const nom = /^var\((--[\w-]+)/.exec(lue)?.[1]
      return nom ? couleur(theme[nom]!, theme) : lue
    }
    const clarte = (hexa: string) => {
      expect(hexa).toMatch(/^#[0-9a-f]{6}$/i)
      const [r, v, b] = [1, 3, 5].map((debut) => {
        const canal = Number.parseInt(hexa.slice(debut, debut + 2), 16) / 255
        return canal <= 0.04045 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * v! + 0.0722 * b!
    }
    const contraste = (une: string, autre: string) => {
      const [fort, faible] = [clarte(une), clarte(autre)].sort((a, b) => b - a)
      return (fort! + 0.05) / (faible! + 0.05)
    }
    const bouton = '&[data-variant="primary"]'
    const allume = (partie: string) => `&[data-checked] [data-slot="switch-${partie}"]`
    const paires = {
      bouton: [valeur("components/button.css", bouton, "color"), valeur("components/button.css", bouton, "background-color"), 4.5],
      interrupteur: [
        valeur("components/switch.css", allume("thumb"), "background"),
        valeur("components/switch.css", allume("control"), "background-color"),
        3,
      ],
    } as const
    const illisibles = Object.entries(themes).flatMap(([nom, theme]) =>
      Object.entries(paires)
        .filter(([, [dessus, fond, seuil]]) => contraste(couleur(dessus, theme), couleur(fond, theme)) < seuil)
        .map(([quoi]) => `${quoi}, ${nom}`),
    )
    expect(illisibles).toEqual([])
  })
})
