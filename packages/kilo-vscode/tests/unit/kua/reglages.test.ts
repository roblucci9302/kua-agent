// kua_change: essais de Kua (M12b-3b) : ce qu'un `.vscode/settings.json` de projet ne peut pas changer à la place de
// l'utilisateur, des interrupteurs qui disent ce que fait le moteur, et plus de contrôle à distance proposé.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { createRoot } from "solid-js"
import { useSlashCommand } from "../../../webview-ui/src/hooks/useSlashCommand"
import type { ExtensionMessage, SlashCommandInfo } from "../../../webview-ui/src/types/messages"
import { jouerCarte } from "./decor-carte"

const racine = path.resolve(import.meta.dir, "../../..")

type Bloc = { properties: Record<string, { scope?: string }> }
const lus = JSON.parse(fs.readFileSync(path.join(racine, "package.json"), "utf8")).contributes.configuration as Bloc | Bloc[]
const reglages = Object.assign({}, ...[lus].flat().map((bloc) => bloc.properties)) as Bloc["properties"]

// Préfixes : un réglage ajouté par Kilo dans une de ces familles est jugé aussi.
const A_L_UTILISATEUR = [
  "extraCaCerts",
  "claudeCodeCompat",
  "maxCost",
  "attention.",
  "showAutoApprovalReason",
  "autoApprove.",
  "autocomplete.",
  "browserAutomation.",
  "experimental.",
  "agentManager.",
]

/** Le menu « / » avec les commandes `serveur` d'un projet. */
function menu(saisie: string, serveur: SlashCommandInfo[] = []) {
  const recevoir = new Set<(message: ExtensionMessage) => void>()
  return createRoot((fin) => {
    const slash = useSlashCommand(
      {
        postMessage: () => {},
        onMessage: (suite) => {
          recevoir.add(suite)
          return () => recevoir.delete(suite)
        },
      },
      { action: () => {}, enabled: () => true },
    )
    for (const suite of recevoir) suite({ type: "commandsLoaded", commands: serveur } as ExtensionMessage)
    slash.onInput(saisie, saisie.length)
    const rendu = { connues: slash.commands(), noms: slash.results().map((c) => c.name) }
    fin()
    return rendu
  })
}

describe("kua reglages", () => {
  it("un projet ne change ni certificats, ni navigateur, ni alertes, ni envoi de code", () => {
    for (const famille of A_L_UTILISATEUR) {
      const siens = Object.entries(reglages).filter(([cle]) => cle.startsWith(`kilo-code.new.${famille}`))
      expect(siens.length, famille).toBeGreaterThan(0)
      expect(siens.filter(([, reglage]) => reglage.scope !== "application").map(([cle]) => cle)).toEqual([])
    }
  })

  it("une préférence d'affichage reste réglable par projet", () => {
    expect(reglages["kilo-code.new.fontSize"]?.scope).toBeUndefined()
  })

  it("formateurs et vérificateurs : l'interrupteur dit ce que fait le moteur", async () => {
    await jouerCarte("reglages", ["interrupteurs"])
  }, 60_000)

  it("la page des réglages ne propose plus le contrôle à distance", async () => {
    await jouerCarte("reglages", ["distance"])
  }, 60_000)

  it("menu « / » : plus de contrôle à distance ; une commande du projet de ce nom reste", () => {
    expect(menu("/").noms.length).toBeGreaterThan(5)
    expect(menu("/").connues.map((c) => c.name)).not.toContain("remote")
    const sienne = { name: "remote", description: "Joindre le serveur", source: "command" as const, hints: [] }
    expect(menu("/remote", [sienne]).noms).toContain("remote")
  })
})
