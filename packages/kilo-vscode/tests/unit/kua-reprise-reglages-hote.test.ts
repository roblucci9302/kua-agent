// kua_change: essais de Kua. L'appel de l'éditeur pour « reprendre mes réglages » : les listes, les extensions demandées
// une par une après le clic, le compte rendu et « Annuler la reprise ». Couture : `reprendre`, avec un faux éditeur.
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import * as vscode from "vscode"
import { reprendre } from "../../src/kua/reprise-reglages-hote"
import { dossiersConnus } from "../../src/kua/reprise-reglages/sources"
import { t } from "../../src/services/i18n"
import { decor, ecrire, extension, lire, ranger } from "./kua/decor-reprise"

type Choix = { label: string; picked?: boolean }
// Le double de l'éditeur, partagé par tous les essais : ce qui est remplacé ici est remis après chacun.
const fenetre = vscode.window as unknown as Record<string, unknown>
const commandes = vscode.commands as unknown as Record<string, unknown>
const travail = vscode.workspace as unknown as { textDocuments: unknown[] }
const origines = { ...fenetre }
const executer = commandes.executeCommand
const catalogue = vscode.extensions as unknown as Record<string, unknown>
const chercher = catalogue.getExtension

let listes: Choix[][]
let messages: string[]
let installees: string[]
let documents: string[]
/** Ce que l'utilisateur clique, message après message ; `undefined` : il ferme. */
let clics: Array<string | undefined>
let repondre: (items: Choix[], rang: number) => unknown

beforeEach(() => {
  listes = []
  messages = []
  installees = []
  documents = []
  clics = []
  // La source d'abord (une seule), puis tout ce qui est coché.
  repondre = (items, rang) => (rang === 0 ? items[0] : items.filter((i) => i.picked))
  fenetre.showQuickPick = async (items: Choix[]) => {
    listes.push(items)
    return repondre(items, listes.length - 1)
  }
  const dire = async (message: string) => {
    messages.push(message)
    return clics.shift()
  }
  fenetre.showInformationMessage = dire
  fenetre.showWarningMessage = dire
  // Aucune extension n'est encore là.
  catalogue.getExtension = () => undefined
  fenetre.showTextDocument = async (doc: { getText: () => string }) => void documents.push(doc.getText())
  fenetre.withProgress = async (_options: unknown, tache: (p: unknown, jeton: unknown) => Promise<unknown>) =>
    tache({ report: () => undefined }, { isCancellationRequested: false })
  commandes.executeCommand = async (commande: string, id: string) => {
    expect(commande).toBe("workbench.extensions.installExtension")
    if (id === "a.absente") throw new Error("not found")
    installees.push(id)
  }
})

afterEach(() => {
  Object.assign(fenetre, origines)
  delete fenetre.withProgress
  commandes.executeCommand = executer
  catalogue.getExtension = chercher
  travail.textDocuments.splice(0)
  ranger()
})

function scene() {
  const d = decor()
  const source = dossiersConnus("linux", d.maison)[0]!
  ecrire(path.join(source.utilisateur, "settings.json"), { "editor.tabSize": 2, "workbench.colorTheme": "Nuit" })
  extension(source.extensions, "a.theme", { themes: [{ label: "Nuit" }] })
  const reglages = path.join(d.kua, "settings.json")
  const lancer = () => reprendre({ maison: d.maison, systeme: "linux", kua: d.kua })
  return { ...d, source, reglages, lancer }
}

describe("kua reprise reglages hote", () => {
  it("sans autre éditeur, le dit et ne montre aucune liste", async () => {
    const d = decor()
    await reprendre({ maison: d.maison, systeme: "linux", kua: d.kua })
    expect(listes).toEqual([])
    expect(messages).toEqual([t("kua.reprise.aucune")])
  })

  it("tout est coché, et le thème d'une extension installée est repris", async () => {
    const s = scene()
    await s.lancer()
    expect(listes[1]?.map((i) => i.picked)).toEqual([true, true])
    expect(installees).toEqual(["a.theme"])
    expect(JSON.parse(lire(s.reglages))).toEqual({ "editor.tabSize": 2, "workbench.colorTheme": "Nuit" })
  })

  it("une liste fermée n'écrit rien et n'installe rien", async () => {
    const s = scene()
    for (const ferme of [0, 1]) {
      listes = []
      repondre = (items, rang) => (rang === ferme ? undefined : items[0])
      await s.lancer()
    }
    expect(installees).toEqual([])
    expect(fs.existsSync(s.reglages)).toBe(false)
    expect(messages).toEqual([])
  })

  it("une extension absente du magasin est dite à la fin, et le reste continue", async () => {
    const s = scene()
    extension(s.source.extensions, "a.absente")
    clics = [t("kua.reprise.detail"), undefined]
    await s.lancer()
    expect(installees).toEqual(["a.theme"])
    expect(documents[0]).toContain("a.absente")
    expect(fs.existsSync(s.reglages)).toBe(true)
  })

  it("« Annuler la reprise » remet les fichiers, même après avoir lu le détail", async () => {
    const s = scene()
    ecrire(s.reglages, "{}\n")
    clics = [t("kua.reprise.detail"), t("kua.reprise.annuler")]
    await s.lancer()
    expect(lire(s.reglages)).toBe("{}\n")
    expect(messages.at(-1)).toBe(t("kua.reprise.annulee"))
  })

  it("un fichier de réglages ouvert et non enregistré n'est pas écrit", async () => {
    const s = scene()
    ecrire(s.reglages, "{}\n")
    travail.textDocuments.push({ isDirty: true, uri: { scheme: "file", fsPath: s.reglages } })
    clics = [t("kua.reprise.detail")]
    await s.lancer()
    expect(lire(s.reglages)).toBe("{}\n")
    expect(documents[0]).toContain("settings.json")
  })
})
