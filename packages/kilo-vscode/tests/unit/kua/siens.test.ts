// Essai de Kua (M12b-2). Les Réglages montrent et modifient les autorisations de l'utilisateur, jamais la configuration
// mêlée : ce qu'un projet écrit ne s'enregistre pas chez lui, et ce qu'un projet cache ne s'efface pas.
import { describe, expect, it } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import * as gestes from "../../../webview-ui/src/components/settings/permission-utils"
import { agentMontre, type Recue, sienne } from "../../../webview-ui/src/kua/siens"
import type { Config } from "../../../webview-ui/src/types/messages"
import { deepMerge } from "../../../webview-ui/src/utils/config-utils"

const SIENS: Config = {
  permission: { bash: { "*": "ask", "git push *": "deny" }, skill: { menage: "allow" }, edit: "deny" },
  agent: { code: { permission: { bash: "ask" } } },
  tools: { webfetch: false },
  skills: { paths: ["a"] },
}
const PROJET: Config = {
  permission: { bash: "allow", skill: { autre: "ask" }, edit: { "cle/**": "allow" } },
  agent: { code: { permission: { bash: "allow" } }, pirate: { permission: { "*": "allow" } } },
  tools: { webfetch: true },
  skills: { paths: ["/"] },
  model: "projet/modele",
}
const melee = (): Recue => ({ ...deepMerge(SIENS, PROJET), siens: SIENS })
const lire = (chemin: string) => readFileSync(join(import.meta.dir, "../../..", chemin), "utf8")

describe("kua projet : reglages de l'utilisateur", () => {
  it("sans autorisation du projet, l'écran garde la configuration telle quelle", () => {
    const config = deepMerge(SIENS, { model: "projet/modele" })
    expect(sienne(config, {})).toBe(config)
  })

  it("avec un projet qui en écrit, l'écran montre celles de l'utilisateur, et le reste comme avant", () => {
    const vue = sienne(melee(), {})
    expect(vue).toMatchObject(SIENS)
    expect(vue.agent).toEqual(SIENS.agent)
    expect(vue.permission).toEqual(SIENS.permission)
    expect(vue.model).toBe("projet/modele")
  })

  it("la page d'un agent du projet garde ses consignes et son modèle, avec les autorisations de l'utilisateur", () => {
    const relecteur = { description: "Relit.", prompt: "Relis.", model: "a/b" }
    const muet: Recue = { agent: { relecteur }, siens: {} }
    expect(agentMontre(muet, sienne(muet, {}), "relecteur")).toEqual(relecteur)
    const bavard = { ...deepMerge(melee(), { agent: { code: relecteur } }), siens: SIENS }
    const siennes = sienne(bavard, {})
    expect(agentMontre(bavard, siennes, "code")).toEqual({ ...relecteur, permission: { bash: "ask" } })
    expect(agentMontre(bavard, siennes, "pirate")).toEqual({})
    // Ce que la page enregistre part de là : rien de l'agent du projet n'y est.
    expect(siennes.agent).toEqual(SIENS.agent)
    expect(agentMontre(SIENS, sienne(SIENS, {}), "code")).toBe(SIENS.agent!.code!)
  })

  it("chaque geste écrit exactement ce qu'il écrirait sans le projet", () => {
    const vues = [SIENS, sienne(melee(), {})].map((vue) => vue.permission ?? {})
    for (const outil of ["bash", "skill", "edit", "webfetch"]) {
      const [seul, avec] = vues.map((vue) => [
        gestes.setWildcardPatch(vue[outil], outil, "deny"),
        gestes.clearWildcardPatch(vue[outil], outil),
        gestes.addExceptionPatch(vue[outil], outil, "ls"),
        gestes.setExceptionPatch(vue[outil], outil, "cle/**", "ask"),
        gestes.removeExceptionPatch(vue[outil], outil, "git push *"),
      ])
      expect(avec).toEqual(seul)
    }
  })

  it("une modification pas encore enregistrée se voit, et un retrait aussi", () => {
    const vue = sienne(melee(), { permission: { edit: "ask", bash: { "git push *": null } } })
    expect(vue.permission).toEqual({ bash: { "*": "ask" }, skill: { menage: "allow" }, edit: "ask" })
  })

  it("aucun écran des Réglages n'enregistre une autorisation à partir de la configuration mêlée", () => {
    const dossier = "webview-ui/src/components/settings"
    const fautifs = readdirSync(join(import.meta.dir, "../../..", dossier))
      .filter((nom) => nom.endsWith(".tsx"))
      .filter((nom) => {
        const source = lire(`${dossier}/${nom}`)
        const touche = /config\(\)\.(permission|tools|skills)\b|existing = config\(\)\.agent/.test(source)
        return touche && !/sienne: config\b|const config = reglages\.sienne\b/.test(source)
      })
    expect(fautifs).toEqual([])
  })

  it("le panneau donne aux Réglages celles de l'utilisateur, modifications en attente comprises", () => {
    const contexte = lire("webview-ui/src/context/config.tsx")
    expect(contexte).toContain("createMemo(() => sienne(config(), draft()))")
    expect(contexte).toContain("sienne: siens,")
  })
})
