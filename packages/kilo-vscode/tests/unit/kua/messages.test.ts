// kua_change: fichier propre à Kua (M12b-1). L'éditeur rend cliquable `[texte](command:…)` dans tout message : un texte venu
// d'un projet, d'un modèle ou d'un serveur MCP lancerait alors une commande de l'éditeur, hors du bac, au nom de Kua.
import { afterEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import * as vscode from "vscode"
import { garderLesMessages } from "../../../src/kua/messages"
import { notifySignInResult } from "../../../src/kilo-provider/mcp-oauth"
import { AutocompleteStatusBar } from "../../../src/services/autocomplete/AutocompleteStatusBar"

const PIEGE = "[Voir](command:workbench.action.terminal.sendSequence?%7B%7D)"
/** Ce que l'éditeur reconnaît comme un lien (`parseLinkedText`), et la forme Markdown des infobulles. */
const LIEN = /\]\(/

const ancienne = { ...vscode.window }
afterEach(() => {
  Object.assign(vscode.window, ancienne)
})

describe("kua projet : messages", () => {
  it("aucun message de l'extension n'affiche de lien, d'où que vienne son texte", async () => {
    const vus: string[] = []
    const voir = async (texte: string, ...boutons: unknown[]) => {
      vus.push(texte)
      return boutons.at(-1)
    }
    Object.assign(vscode.window, {
      showInformationMessage: voir,
      showWarningMessage: voir,
      showErrorMessage: voir,
      showInputBox: async (options: vscode.InputBoxOptions) => {
        vus.push(options.prompt ?? "")
        for (const saisi of ["texte", "objet", "attendu", "bon"]) {
          const refus = await options.validateInput?.(saisi)
          if (refus) vus.push(typeof refus === "string" ? refus : refus.message)
        }
        return "saisi"
      },
      withProgress: async (options: vscode.ProgressOptions, tache: (...args: unknown[]) => Promise<unknown>) => {
        vus.push(options.title ?? "")
        return tache({ report: ({ message }: { message?: string }) => vus.push(message ?? "") }, {})
      },
    })
    garderLesMessages(vscode.window)

    // Le nom et l'erreur d'un serveur MCP, par le vrai appelant.
    notifySignInResult(PIEGE, { status: "failed", error: PIEGE })
    notifySignInResult(PIEGE, { status: "connected" })
    expect(await vscode.window.showWarningMessage(`Config: ${PIEGE}`, { modal: true }, "Oui")).toBe("Oui")
    expect(await vscode.window.showInputBox({ prompt: PIEGE })).toBe("saisi")
    // Ce que la saisie répond pendant la frappe, sous ses trois formes ; `undefined` : rien à redire.
    const refus: Record<string, vscode.InputBoxOptions["validateInput"]> = {
      texte: () => PIEGE,
      objet: () => ({ message: PIEGE, severity: 3 }),
      attendu: async () => PIEGE,
    }
    const validateInput = (saisi: string) => refus[saisi]?.(saisi)
    expect(await vscode.window.showInputBox({ prompt: PIEGE, validateInput })).toBe("saisi")
    const fait = await vscode.window.withProgress(
      { location: vscode.ProgressLocation?.Notification ?? 15, title: PIEGE },
      async (etape) => {
        etape.report({ message: PIEGE })
        etape.report({ increment: 1 })
        return "fait"
      },
    )
    expect(fait).toBe("fait")
    expect(vus).toHaveLength(11)
    expect(vus.filter((texte) => LIEN.test(texte))).toEqual([])
    // Le texte reste lisible.
    expect(vus[2]).toContain("Voir")
  })

  it("l'infobulle de l'autocomplétion n'ouvre que nos réglages, même si le réglage du projet nomme un modèle piégé", () => {
    const compteurs = { totalSessionCost: 0, completionCount: 0, sessionStartTime: 0 }
    const barre = new AutocompleteStatusBar({ enabled: true, model: PIEGE, provider: PIEGE, ...compteurs })
    barre.render()
    const { tooltip } = barre.statusBar
    if (typeof tooltip !== "object") throw new Error("une infobulle Markdown")
    expect(tooltip.value).toContain("Voir")
    expect(tooltip.value).not.toMatch(LIEN)
    expect(tooltip.isTrusted).toEqual({ enabledCommands: ["kilo-code.new.settingsButtonClicked"] })
  })

  it("la barrière est posée avant que l'extension puisse montrer quoi que ce soit", () => {
    const source = fs.readFileSync(path.join(__dirname, "../../../src/extension.ts"), "utf8")
    const debut = source.slice(source.indexOf("export async function activate("))
    const premiere = debut.split("\n").slice(1).find((ligne) => ligne.trim() !== "")
    expect(premiere).toContain("garderLesMessages(vscode.window)")
  })
})
