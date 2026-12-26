// kua_change: fichier propre à Kua (M12b-3b, lot A). L'écran d'une demande sur les réglages de l'éditeur : la carte réelle
// (fixture tests/fixtures/kua/carte-editeur.tsx), et l'approbation automatique, à qui le moteur ne laisse pas répondre.
import { afterEach, describe, expect, it } from "bun:test"
import * as vscode from "vscode"
import type { Event, KiloClient } from "@kilocode/sdk/v2/client"
import { registerToggleAutoApprove } from "../../../src/commands/toggle-auto-approve"
import type { KiloConnectionService } from "../../../src/services/cli-backend/connection-service"
import { jouerCarte } from "./decor-carte"

const lireReglages = vscode.workspace.getConfiguration

afterEach(() => {
  Object.assign(vscode.workspace, { getConfiguration: lireReglages })
})

describe("kua editeur : ecran", () => {
  it("la carte dit pourquoi Kua demande, en français et en anglais", async () => {
    await jouerCarte("carte-editeur", [])
  })

  it("l'approbation automatique allumée laisse la carte à l'utilisateur", async () => {
    Object.assign(vscode.workspace, {
      getConfiguration: () => ({ get: () => true, inspect: () => ({ globalValue: true }), update: async () => {} }),
    })
    const demande = { id: "reglages", sessionID: "s", metadata: { editorSettings: true } }
    const reponses: object[] = []
    // as : le geste ne se sert que de ces deux appels. Comme le moteur, celui-ci garde la demande tant qu'aucun clic n'y répond.
    const moteur = {
      permission: {
        list: async () => ({ data: reponses.some((reponse) => "interactive" in reponse) ? [] : [demande] }),
        reply: async (reponse: object) => void reponses.push(reponse),
      },
    } as unknown as KiloClient
    const connexion = { getClient: () => moteur, getPermissionDirectory: () => "/projet" } as unknown as KiloConnectionService
    const geste = registerToggleAutoApprove(
      { subscriptions: [] } as unknown as vscode.ExtensionContext, // as : seule la liste sert
      connexion,
      () => "/projet",
      () => ["/projet"],
    )
    const evenement = { type: "permission.asked", properties: demande } as unknown as Extract<
      Event,
      { type: "permission.asked" }
    > // as : les champs lus par le geste
    expect(await geste.approve(evenement)).toBe(false)
  })
})
