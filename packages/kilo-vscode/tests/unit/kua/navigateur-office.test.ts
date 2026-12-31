// kua_change: essais de Kua. Sans rien régler, le navigateur intégré est là, les liens s'ouvrent dehors, et Chrome n'ouvre
// pas sa porte de pilotage. Coutures : package.json et les lectures du réglage, `openBrowserLink`, et les options que le
// vrai `BrowserBroker` donne à Chrome.
import { afterEach, describe, expect, it } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import * as vscode from "vscode"
import { openBrowserLink, shouldOpenLinkInIntegratedBrowser } from "../../../src/browser-links"
import { regleDuNavigateur } from "../../../webview-ui/src/kua/accord-libelles"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { texteReglages } from "../../../webview-ui/src/kua/textes-reglages"
import { FaussePage, monter, type Montage, type Options } from "./decor-navigateur"

const racine = path.resolve(import.meta.dir, "../../..")
const montages: Montage[] = []
const nouveau = async (...options: Parameters<typeof monter>) => {
  const montage = await monter(...options)
  montages.push(montage)
  return montage
}
const origine = {
  workspace: Object.getOwnPropertyDescriptors(vscode.workspace),
  env: Object.getOwnPropertyDescriptors(vscode.env),
  uri: Object.getOwnPropertyDescriptors(vscode.Uri),
}
afterEach(async () => {
  Object.defineProperties(vscode.workspace, origine.workspace)
  Object.defineProperties(vscode.env, origine.env)
  Object.defineProperties(vscode.Uri, origine.uri)
  await Promise.all(montages.splice(0).map(({ courtier }) => courtier.disposeAsync()))
})

const porte = ({ args = [] }: Options) => args.filter((option) => option.startsWith("--remote-debugging"))
const page = () => new FaussePage({ html: "" })

describe("kua navigateur : d'office", () => {
  it("les réglages d'origine : navigateur allumé, liens dehors, pilotage par npx éteint", () => {
    const { contributes } = JSON.parse(fs.readFileSync(path.join(racine, "package.json"), "utf8"))
    const reglages = Object.assign({}, ...[contributes.configuration].flat().map((bloc) => bloc.properties))
    const defaut = (cle: string) => reglages[`kilo-code.new.${cle}`].default
    expect(defaut("experimental.browserAutomation")).toBe(true)
    expect(defaut("agentManager.browser.openLinksIn")).toBe("external")
    expect(defaut("browserAutomation.enabled")).toBe(false)
  })

  it("toutes les lectures du réglage disent la même chose que package.json", () => {
    const lectures = fs
      .readdirSync(path.join(racine, "src"), { recursive: true, encoding: "utf8" })
      .filter((nom) => nom.endsWith(".ts"))
      .flatMap((nom) =>
        [...fs.readFileSync(path.join(racine, "src", nom), "utf8").matchAll(/get(?:<boolean>)?\(\s*"browserAutomation"(?:,\s*(\w+))?/g)].map(
          ([, repli]) => `${nom} : ${repli}`,
        ),
      )
    expect(lectures.length).toBeGreaterThanOrEqual(7)
    expect(lectures.filter((lecture) => !lecture.endsWith(" : true"))).toEqual([])
  })

  it("un lien cliqué s'ouvre dans le navigateur de l'ordinateur, sauf si l'utilisateur a choisi l'autre", async () => {
    const choix: Record<string, unknown> = {}
    const dehors: string[] = []
    Object.defineProperty(vscode.workspace, "isTrusted", { configurable: true, value: true })
    vscode.workspace.getConfiguration = (() => ({
      get: (cle: string, repli: unknown) => choix[cle] ?? repli,
    })) as unknown as typeof vscode.workspace.getConfiguration // as : seule la lecture sert ici
    vscode.Uri.parse = ((valeur: string) => valeur) as unknown as typeof vscode.Uri.parse // as : l'adresse telle quelle
    vscode.env.openExternal = async (cible) => dehors.push(String(cible)) > 0
    await openBrowserLink("https://exemple.test/", () => true)
    expect(dehors).toEqual(["https://exemple.test/"])
    choix.openLinksIn = "integrated"
    expect(shouldOpenLinkInIntegratedBrowser("https://exemple.test/")).toBe(true)
  })

  it("Chrome ne se lance qu'à la première page, sans porte de pilotage", async () => {
    const montage = await nouveau()
    expect(montage.lancements).toHaveLength(0)
    await montage.ouvrir("ses_a", page())
    await montage.ouvrir("ses_b", page(), "https://exemple.test/")
    expect(montage.lancements).toHaveLength(1)
    expect(porte(montage.lancements[0]!.options)).toEqual([])
  })

  it("les outils de développement relancent Chrome avec sa porte et rouvrent la page à la même adresse", async () => {
    const montage = await nouveau()
    await montage.ouvrir("ses_a", page(), "http://localhost:3000/compte")
    const avant = montage.courtier.get("ses_a")!.browserId
    const outils = await montage.courtier.devtools("ses_a")
    expect(montage.lancements).toHaveLength(2)
    expect(montage.lancements[0]!.ferme).toBe(true)
    expect(porte(montage.lancements[1]!.options)).toHaveLength(2)
    expect(porte(montage.lancements[1]!.options)).toContain("--remote-debugging-address=127.0.0.1")
    const apres = montage.courtier.get("ses_a")!
    expect(apres).toMatchObject({ status: "ready", url: "http://localhost:3000/compte", browserId: outils.browserId })
    expect(apres.browserId).not.toBe(avant)
    // La porte est déjà ouverte : pas de second lancement.
    await montage.courtier.devtools("ses_a")
    expect(montage.lancements).toHaveLength(2)
  })

  it("les autres pages le disent, et « Actualiser » les répare", async () => {
    const montage = await nouveau()
    await montage.ouvrir("ses_a", page())
    await montage.ouvrir("ses_b", page(), "http://localhost:4000/")
    await montage.courtier.devtools("ses_a")
    const autre = montage.courtier.get("ses_b")!
    expect(autre.status).toBe("error")
    expect(autre.error).toContain("Refresh")
    expect(await montage.courtier.refresh("ses_b")).toMatchObject({ status: "ready", url: "http://localhost:4000/" })
    expect(montage.lancements).toHaveLength(2)
  })

  it("deux demandes d'outils en même temps : un seul relancement, deux pages rouvertes", async () => {
    const montage = await nouveau()
    await montage.ouvrir("ses_a", page())
    await montage.ouvrir("ses_b", page(), "http://localhost:4000/")
    await Promise.all([montage.courtier.devtools("ses_a"), montage.courtier.devtools("ses_b")])
    expect(montage.lancements).toHaveLength(2)
    expect(["ses_a", "ses_b"].map((session) => montage.courtier.get(session)?.status)).toEqual(["ready", "ready"])
  })

  it("après les outils de développement, le lancement suivant repart sans porte", async () => {
    const montage = await nouveau()
    await montage.ouvrir("ses_a", page())
    await montage.courtier.devtools("ses_a")
    montage.lancements[1]!.tomber()
    expect(montage.courtier.get("ses_a")?.status).toBe("error")
    await montage.courtier.refresh("ses_a")
    expect(montage.lancements).toHaveLength(3)
    expect(porte(montage.lancements[2]!.options)).toEqual([])
  })

  it("la page ne peut plus rouvrir : la demande échoue, et le lancement ordinaire suivant reste sans porte", async () => {
    const allume = { oui: true }
    const montage = await nouveau({ enabled: () => allume.oui })
    await montage.ouvrir("ses_a", page())
    // Le navigateur est éteint par l'utilisateur pendant que Chrome se ferme : rien ne se relance.
    const fermer = montage.lancements[0]!.tomber
    montage.lancements[0]!.tomber = () => {
      allume.oui = false
      fermer()
    }
    await expect(montage.courtier.devtools("ses_a")).rejects.toThrow("disabled")
    allume.oui = true
    await montage.ouvrir("ses_a", page())
    expect(montage.lancements).toHaveLength(2)
    expect(porte(montage.lancements[1]!.options)).toEqual([])
  })

  it("Chrome ne redémarre pas : l'échec est dit, et rouvrir la page marche ensuite, sans porte", async () => {
    const vus: Options[] = []
    const enPanne = { oui: false }
    const montage = await nouveau({
      launch: async (options) => {
        vus.push(options)
        if (enPanne.oui) throw new Error("lancement impossible")
        return {
          newContext: async () => ({
            newPage: async () => page(),
            newCDPSession: async () => ({ send: async () => ({}), detach: async () => undefined }),
            close: async () => undefined,
          }),
          close: async () => undefined,
        } as never // as : un faux navigateur, réduit à ce que le courtier appelle
      },
    })
    await montage.ouvrir("ses_a", page())
    enPanne.oui = true
    await expect(montage.courtier.devtools("ses_a")).rejects.toThrow("could not start")
    enPanne.oui = false
    await montage.ouvrir("ses_a", page())
    expect(montage.courtier.get("ses_a")?.status).toBe("ready")
    expect(vus.map((options) => porte(options).length)).toEqual([0, 2, 0])
  })

  it("sur un site public, la carte distingue lire et agir, et les Réglages disent l'accord à chaque geste", () => {
    for (const [langue, lire, agir, chacun] of [
      ["fr", /^Lire la page de ce site.*https:\/\/exemple\.test$/, /^Agir sur la page de ce site.*https:\/\/exemple\.test$/, /à chaque geste/],
      ["en", /^Read the page of this site.*https:\/\/exemple\.test$/, /^Act on the page of this site.*https:\/\/exemple\.test$/, /each time/],
    ] as const) {
      const dire = (cle: string) => texteKua(langue, cle) ?? cle
      expect(regleDuNavigateur("read:https://exemple.test", dire)).toMatch(lire)
      expect(regleDuNavigateur("act:https://exemple.test", dire)).toMatch(agir)
      expect(regleDuNavigateur("act:local", dire)).toBe(dire("kua.accord.agirLocal"))
      for (const cle of ["settings.autoApprove.tool.browser_act", "settings.permissions.tool.browser_act.description"])
        expect([cle, texteReglages(langue, cle)]).toEqual([cle, expect.stringMatching(chacun)])
    }
  })
})
