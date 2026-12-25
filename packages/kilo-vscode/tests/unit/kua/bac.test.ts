// kua_change: le bac à sable est allumé par défaut sur Mac (M12a, partie A), et l'écran le dit : la page de réglages, le
// bouton du composeur et la carte d'accord de git.
import { describe, expect, it } from "bun:test"
import type { KiloClient } from "@kilocode/sdk/v2/client"
import { avecBac } from "../../../src/shared/bac"
import { bacParDefaut } from "../../../src/kua/bac-defaut"
import { sandboxDefault } from "../../../src/shared/sandbox-session"
import { SandboxPreference } from "../../../src/services/sandbox-preference"
import { modeleKua } from "../../../webview-ui/src/kua/textes"
import { dict as en } from "../../../webview-ui/src/i18n/en"
import { dict as fr } from "../../../webview-ui/src/i18n/fr"

function moteur(sandbox?: { enabled?: boolean }) {
  // as : `sandboxDefault` ne lit que `config.get`.
  return { config: { get: async () => ({ data: { sandbox } }) } } as unknown as KiloClient
}

function preference(choix?: boolean) {
  return new SandboxPreference({
    get: <T>(_cle: string, repli?: T) => (choix === undefined ? repli : (choix as T)), // as : la seule clé est booléenne
    update: async () => {},
  })
}

describe("kua bac : defaut ecran", () => {
  it("nouvelle session : allumé sur Mac, sauf si l'utilisateur l'a éteint", async () => {
    expect(bacParDefaut("darwin")).toBe(true)
    expect(bacParDefaut("linux")).toBe(false)
    expect(await sandboxDefault(preference(), moteur(), "/projet", true)).toBe(true)
    expect(await sandboxDefault(preference(), moteur({}), "/projet", true)).toBe(true)
    expect(await sandboxDefault(preference(), moteur({ enabled: false }), "/projet", true)).toBe(false)
    expect(await sandboxDefault(preference(false), moteur(), "/projet", true)).toBe(false)
    expect(await sandboxDefault(preference(true), moteur({ enabled: false }), "/projet", true)).toBe(true)
    expect(await sandboxDefault(preference(), moteur(), "/projet", false)).toBe(false)
  })

  it("page de réglages et composeur : allumé, réseau ouvert, tant que rien n'est choisi", () => {
    expect(avecBac({}, true)).toEqual({ sandbox: { enabled: true, network: "allow" } })
    expect(avecBac({ sandbox: { network: "deny" } }, true)).toEqual({ sandbox: { enabled: true, network: "deny" } })
    for (const choisi of [{ sandbox: { enabled: false } }, { sandbox: { enabled: true } }])
      expect(avecBac(choisi, true)).toBe(choisi)
    const vide = {}
    expect(avecBac(vide, false)).toBe(vide)
  })

  it("la page et le composeur lisent le réglage appliqué", async () => {
    const lire = (chemin: string) => Bun.file(new URL(`../../../webview-ui/src/components/${chemin}`, import.meta.url)).text()
    const page = await lire("settings/SandboxingTab.tsx")
    expect(page).toContain("avecBac(globalConfig(), features().sandboxByDefault === true)")
    const composeur = await lire("chat/PromptInput.tsx")
    expect(composeur).toContain("avecBac(lueGlobale(), features().sandboxByDefault === true)")
    expect(composeur).toContain("avecBac(lue(), features().sandboxByDefault === true)")
  })

  it("aucun texte ne dit encore que git sort du bac, ni ne nomme un autre produit", () => {
    const cles = [
      "notification.permission.titleSandboxEscalation",
      "notification.permission.descriptionSandboxEscalation",
      "prompt.action.sandbox.enabled",
      "prompt.action.sandbox.disabled",
      "prompt.action.sandbox.description.enabled",
      "prompt.action.sandbox.description.escalation",
      "settings.sandboxing.enabled.description",
    ]
    for (const [langue, dictionnaire] of [
      ["fr", fr],
      ["en", en],
    ] as const)
      for (const cle of cles) {
        const texte = modeleKua(langue, cle, dictionnaire, en) ?? ""
        expect([cle, texte.length > 0]).toEqual([cle, true])
        expect(texte).not.toMatch(/Kilo|en dehors|outside|leave it/)
        // Les clés ne s'ouvrent plus jamais dans le bac : l'accord de git n'en promet plus l'usage.
        expect(texte).not.toMatch(/tes accès|your git credentials/)
      }
  })
})
