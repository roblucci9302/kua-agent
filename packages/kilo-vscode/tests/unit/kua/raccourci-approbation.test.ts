// kua_change: essais de Kua (M12c-c). Sur un Mac, la protection entoure les commandes et les ordinaires ne demandent plus
// rien : le raccourci qui approuve tout, et son réglage, n'y servent plus. Ailleurs, rien ne change.
import { afterAll, beforeEach, describe, expect, it } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Event, KiloClient } from "@kilocode/sdk/v2/client"
import * as vscode from "vscode"
import { registerToggleAutoApprove } from "../../../src/commands/toggle-auto-approve"
import type { KiloConnectionService } from "../../../src/services/cli-backend/connection-service"

const COMMANDE = "kilo-code.new.toggleAutoApprove"
const REGLAGE = "kilo-code.new.autoApprove.enabled"
const DEPOT = path.resolve(import.meta.dir, "../../../../..")
const MANIFESTE = path.join(DEPOT, "packages/kilo-vscode/package.json")

// as : l'éditeur d'essai ne donne que ces trois parties ; chacune est remise à la fin.
const editeur = vscode as unknown as {
  workspace: { getConfiguration: unknown; onDidChangeConfiguration: unknown }
  window: { showInformationMessage: unknown }
  commands: { registerCommand: unknown }
}
const avant = {
  workspace: { ...editeur.workspace },
  window: { ...editeur.window },
  commands: { ...editeur.commands },
}
afterAll(() => {
  Object.assign(editeur.workspace, avant.workspace)
  Object.assign(editeur.window, avant.window)
  Object.assign(editeur.commands, avant.commands)
})

const vus = { ecrits: [] as unknown[], messages: [] as string[], reponses: [] as string[] }
const commandes = new Map<string, () => unknown>()
let change: ((evenement: { affectsConfiguration(cle: string): boolean }) => void) | undefined

beforeEach(() => {
  for (const liste of Object.values(vus)) liste.length = 0
  commandes.clear()
  change = undefined
  // Un utilisateur qui avait allumé l'approbation automatique avant cette version.
  editeur.workspace.getConfiguration = () => ({
    inspect: () => ({ globalValue: true }),
    update: async (_cle: string, valeur: unknown) => void vus.ecrits.push(valeur),
  })
  editeur.workspace.onDidChangeConfiguration = (suivre: typeof change) => {
    change = suivre
    return { dispose() {} }
  }
  editeur.window.showInformationMessage = async (message: string) => void vus.messages.push(message)
  editeur.commands.registerCommand = (nom: string, geste: () => unknown) => {
    commandes.set(nom, geste)
    return { dispose() {} }
  }
})

function enregistrer(plateforme: NodeJS.Platform) {
  const client = {
    permission: {
      list: async () => ({ data: [{ id: "per_attente" }] }),
      reply: async ({ requestID }: { requestID: string }) => void vus.reponses.push(requestID),
    },
  } as unknown as KiloClient // as : seules ces deux routes servent ici
  const connexion = {
    getClient: () => client,
    getPermissionDirectory: () => "/projet",
  } as unknown as KiloConnectionService // as : seules ces deux méthodes servent ici
  const contexte = { subscriptions: [] } as unknown as vscode.ExtensionContext // as : seule cette liste sert ici
  return registerToggleAutoApprove(contexte, connexion, () => "/projet", () => ["/projet"], plateforme)
}

const demande = {
  type: "permission.asked",
  properties: { id: "per_essai", sessionID: "ses_essai", permission: "bash", patterns: ["rm a"], always: [], metadata: {} },
} as unknown as Extract<Event, { type: "permission.asked" }> // as : les champs que lit l'approbation

interface Entree {
  command: string
  when?: string
}
interface Manifeste {
  contributes: {
    commands: Entree[]
    keybindings: Entree[]
    menus: { commandPalette: Entree[] }
    configuration: { properties: Record<string, unknown> }
  }
}
const lire = (fichier: string): Manifeste => JSON.parse(fs.readFileSync(fichier, "utf8"))

describe("kua raccourci d'approbation", () => {
  it("sur un Mac, le réglage déjà enregistré est ignoré : aucune question n'est approuvée à la place de l'utilisateur", async () => {
    const approbation = enregistrer("darwin")
    expect(approbation.active()).toBe(false)
    expect(await approbation.approve(demande)).toBe(false)
    change?.({ affectsConfiguration: () => true })
    expect(approbation.active()).toBe(false)
    expect(await approbation.approve(demande)).toBe(false)
    expect(vus.reponses).toEqual([])
  })

  it("sur un Mac, la commande existe encore et ne fait rien", async () => {
    const approbation = enregistrer("darwin")
    const suivis: boolean[] = []
    approbation.onChange((actif) => suivis.push(actif))
    expect(commandes.has(COMMANDE)).toBe(true)
    await commandes.get(COMMANDE)?.()
    expect(await approbation.toggle()).toBe(false)
    expect([approbation.active(), suivis, vus]).toEqual([false, [], { ecrits: [], messages: [], reponses: [] }])
  })

  it("ailleurs, rien ne change : réglage suivi, question approuvée, commande qui éteint", async () => {
    const approbation = enregistrer("linux")
    expect(approbation.active()).toBe(true)
    expect(await approbation.approve(demande)).toBe(true)
    expect(vus.reponses).toEqual(["per_essai"])
    await commandes.get(COMMANDE)?.()
    expect([approbation.active(), vus.ecrits]).toEqual([false, [false]])
  })

  it("sur un Mac, ni le clavier ni la palette ne la proposent", () => {
    const { keybindings, menus } = lire(MANIFESTE).contributes
    for (const place of [keybindings, menus.commandPalette])
      expect(place.filter(({ command }) => command === COMMANDE).map(({ when }) => when)).toEqual(["!isMac"])
  })

  it("l'application livrée, qui n'existe que pour Mac, n'a plus ce réglage, et la vérification sait le dire", () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-raccourci-"))
    try {
      const copie = path.join(dossier, "package.json")
      // Comme à la construction : l'identité de Kua, puis le filtre.
      fs.writeFileSync(copie, JSON.stringify({ ...lire(MANIFESTE), ...lire(path.join(DEPOT, "kua/identite.json")) }))
      const filtrer = (...options: string[]) =>
        Bun.spawnSync([process.execPath, path.join(DEPOT, "kua/filtrer-manifeste.ts"), ...options, copie])
      const origine = lire(copie).contributes.configuration.properties[REGLAGE]
      expect(origine).toBeDefined()
      expect(filtrer().exitCode).toBe(0)
      const livre = lire(copie)
      expect(Object.keys(livre.contributes.configuration.properties)).not.toContain(REGLAGE)
      const juste = filtrer("--verifier")
      expect([juste.exitCode, juste.stderr.toString()]).toEqual([0, ""])
      livre.contributes.configuration.properties[REGLAGE] = { type: "boolean", default: false }
      fs.writeFileSync(copie, JSON.stringify(livre))
      const verdict = filtrer("--verifier")
      expect([verdict.exitCode, verdict.stderr.toString()]).toEqual([1, expect.stringContaining(REGLAGE)])
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true })
    }
  })
})
