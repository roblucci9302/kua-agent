// kua_change: essais de Kua (M4b-3, « les restes de Kilo ») : rien de Kilo qui ne marche plus à l'écran. Ni
// fournisseur à ajouter, ni autocomplétion (sans service tant qu'elle n'est pas rebranchée sur notre serveur).
// Coutures : les vrais composants (tests/fixtures/kua/restes.tsx), les vraies fonctions de l'extension, un vrai
// KiloProvider, et le script qui filtre le manifeste à la construction.
import { afterEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { enregistrerCompletion } from "../../../src/kua/completion"
import { ensureBackendForAutocomplete } from "../../../src/services/autocomplete/ensure-backend"
import { buildAutocompleteSettingsMessage } from "../../../src/services/autocomplete/settings"
import { fauxPanneau, fermerTout } from "./decor-acces"
import { preparerFixture } from "./fixture"

const jouer = preparerFixture("restes")
const depot = path.resolve(import.meta.dir, "../../../../..")
const SAISIE = "kilo-code.new.autocomplete."

/** Pose une valeur sur le double de vscode, le temps d'un essai. */
const poses: (() => void)[] = []
function poser(objet: object, cle: string, valeur: unknown) {
  const avant = Object.getOwnPropertyDescriptor(objet, cle)
  Object.defineProperty(objet, cle, { configurable: true, writable: true, value: valeur })
  poses.push(() => {
    if (avant) Object.defineProperty(objet, cle, avant)
    else Reflect.deleteProperty(objet, cle)
  })
}
const reglages = (valeurs: Record<string, unknown>) =>
  poser(vscode.workspace, "getConfiguration", () => ({
    get: (cle: string, repli?: unknown) => (cle in valeurs ? valeurs[cle] : repli),
    inspect: () => undefined,
    update: async () => {},
  }))

afterEach(() => {
  for (const remettre of poses.splice(0).reverse()) remettre()
  fermerTout()
})

describe("kua restes de kilo", () => {
  it("aucun texte de Kua ne demande une clé de fournisseur, que l'utilisateur ne peut pas ajouter", () => {
    const source = fs.readFileSync(path.join(depot, "packages/kilo-vscode/webview-ui/src/kua/textes.ts"), "utf8")
    const fautifs = source.split("\n").filter((ligne) => /\bclé de ton fournisseur|provider's key/i.test(ligne))
    expect(fautifs).toEqual([])
  })

  it("les Réglages n'ont ni onglet Fournisseurs ni onglet d'autocomplétion", async () => {
    await jouer("onglets")
  }, 30_000)

  it("l'onglet des fournisseurs, demandé ou mémorisé, retombe sur Modèles", async () => {
    await jouer("onglet-demande", "providers")
  }, 30_000)

  it("l'onglet d'autocomplétion, demandé ou mémorisé, retombe sur Modèles", async () => {
    await jouer("onglet-demande", "autocomplete")
  }, 30_000)

  it("le repli de l'onglet indexation retombe sur Modèles", async () => {
    await jouer("repli-indexation")
  }, 30_000)

  it("la recherche des Réglages ne mène ni aux fournisseurs ni à l'autocomplétion", async () => {
    await jouer("recherche")
  }, 30_000)

  it("l'onglet Modèles n'a pas de ligne pour un modèle d'autocomplétion", async () => {
    await jouer("modeles")
  }, 30_000)

  it("un accès refusé par notre serveur montre la carte de Kua, sans invite à connecter un fournisseur", async () => {
    await jouer("acces")
  }, 30_000)

  it("sans aucun modèle, le menu dit « Aucun modèle », en français", async () => {
    await jouer("aucun-modele", "fr")
  }, 30_000)

  it("sans aucun modèle, le menu dit « No model », en anglais", async () => {
    await jouer("aucun-modele", "en")
  }, 30_000)

  it("le service d'autocomplétion, ses commandes et son élément de la barre d'état ne sont pas enregistrés", async () => {
    const commandes: string[] = []
    const barres: unknown[] = []
    const lus: string[] = []
    poser(vscode.commands, "registerCommand", (nom: string) => {
      commandes.push(nom)
      return { dispose: () => {} }
    })
    poser(vscode.window, "createStatusBarItem", () => {
      barres.push(true)
      return { show: () => {}, hide: () => {}, dispose: () => {} }
    })
    const memoire = {
      get: (cle: string) => void lus.push(cle),
      update: async () => {},
    }
    const contexte = { subscriptions: [] as unknown[], globalState: memoire }
    await enregistrerCompletion(contexte as never, {} as never)
    expect({ lus, commandes, barres: barres.length, inscrits: contexte.subscriptions.length }).toEqual({
      lus: [],
      commandes: [],
      barres: 0,
      inscrits: 0,
    })
    // Et l'extension ne le nomme plus : ce qu'elle importe, elle l'embarque.
    const source = fs.readFileSync(path.join(depot, "packages/kilo-vscode/src/extension.ts"), "utf8")
    expect(source).not.toMatch(/AutocompleteServiceManager|registerAutocompleteProvider/)
  })

  it("la saisie assistée du composeur est annoncée coupée, même si un ancien réglage la demande", () => {
    reglages({ enableChatAutocomplete: true })
    expect(buildAutocompleteSettingsMessage().settings.enableChatAutocomplete).toBe(false)
  })

  it("une demande de saisie assistée reste sans effet", async () => {
    const { panneau, recevoir, recus } = await fauxPanneau(undefined)
    await recevoir({ type: "requestChatCompletion", text: "const a = ", requestId: "r1" })
    expect(panneau.chatAutocomplete ?? null).toBeNull()
    expect(recus("chatCompletionResult")).toEqual([])
  })

  it("le moteur est préchauffé même quand l'ancien réglage d'autocomplétion est éteint", () => {
    reglages({ enableAutoTrigger: false })
    const dossiers: string[] = []
    ensureBackendForAutocomplete({ connect: async (dossier: string) => void dossiers.push(dossier) } as never)
    expect(dossiers).toEqual(["/repo"])
  })

  const filtrer = (...args: string[]) => {
    const fin = Bun.spawnSync([process.execPath, path.join(depot, "kua/filtrer-manifeste.ts"), ...args])
    return { code: fin.exitCode, erreurs: fin.stderr.toString() }
  }
  const temporaire = (manifeste: unknown) => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-restes-"))
    poses.push(() => fs.rmSync(dossier, { recursive: true, force: true }))
    const fichier = path.join(dossier, "package.json")
    fs.writeFileSync(fichier, JSON.stringify(manifeste))
    return fichier
  }

  it("le manifeste construit n'a ni commande, ni raccourci, ni menu, ni réglage d'autocomplétion", () => {
    const origine = JSON.parse(fs.readFileSync(path.join(depot, "packages/kilo-vscode/package.json"), "utf8"))
    expect(JSON.stringify(origine.contributes)).toContain(SAISIE)
    const fichier = temporaire(origine)
    expect(filtrer(fichier).code).toBe(0)
    const construit = JSON.parse(fs.readFileSync(fichier, "utf8"))
    expect(JSON.stringify(construit.contributes)).not.toContain(SAISIE)
    // Rien d'autre ne tombe.
    const commandes = (manifeste: { contributes: { commands: { command: string }[] } }) =>
      manifeste.contributes.commands.map(({ command }) => command).filter((nom) => !nom.startsWith(SAISIE))
    expect(commandes(construit)).toEqual(commandes(origine))
    expect(construit.contributes.keybindings.length).toBe(
      origine.contributes.keybindings.filter((r: { command: string }) => !r.command.startsWith(SAISIE)).length,
    )
  })

  it("la vérification du manifeste échoue s'il reste une entrée d'autocomplétion, quelle qu'elle soit", () => {
    const commande = `${SAISIE}generateSuggestions`
    const restes: Record<string, unknown> = {
      commande: { commands: [{ command: commande, title: "Suggérer" }] },
      raccourci: { keybindings: [{ command: commande, key: "cmd+l" }] },
      menu: { menus: { commandPalette: [{ command: commande }] } },
      reglage: { configuration: { properties: { [`${SAISIE}model`]: { type: "string" } } } },
    }
    for (const [nom, contributes] of Object.entries(restes)) {
      const fin = filtrer("--verifier", temporaire({ description: "Un agent", contributes }))
      expect([nom, fin.code]).toEqual([nom, 1])
      expect(fin.erreurs).toContain("autocompl")
    }
    expect(filtrer("--verifier", temporaire({ description: "Un agent", contributes: {} })).code).toBe(0)
  })
})
