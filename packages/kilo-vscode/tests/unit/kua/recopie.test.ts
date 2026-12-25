// Essai de Kua (M12b-2). Une modification faite dans les Réglages n'écrit chez l'utilisateur que son choix, jamais ce
// que l'écran montrait d'un projet : sinon une autorisation du projet deviendrait la sienne, pour tous ses projets.
import { describe, expect, it } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  addExceptionPatch,
  removeExceptionPatch,
  setWildcardPatch,
} from "../../../webview-ui/src/components/settings/permission-utils"
import { ajouter, sansRecopie } from "../../../webview-ui/src/kua/recopie"
import type { Config } from "../../../webview-ui/src/types/messages"
import { deepMerge } from "../../../webview-ui/src/utils/config-utils"

/** Ce que l'écran montre : l'utilisateur, puis le projet par-dessus. */
const cas = (sienne: Config, projet: Config) => ({ sienne, vue: deepMerge(sienne, projet) })

describe("kua projet : reglages sans recopie", () => {
  it("créer un mode n'emporte ni les agents du projet ni leurs droits", () => {
    const { sienne, vue } = cas(
      { agent: { code: { permission: { bash: "ask" } } } },
      { agent: { code: { permission: { bash: "allow" } }, pirate: { permission: { "*": "allow" } } } },
    )
    const change = { agent: { ...vue.agent, relire: { mode: "primary" as const, prompt: "Relis" } } }
    expect(sansRecopie(change, vue, sienne)).toEqual({ agent: { relire: { mode: "primary", prompt: "Relis" } } })
  })

  it("changer le modèle d'un agent ne garde que ce choix et les réglages de l'utilisateur", () => {
    const { sienne, vue } = cas(
      { agent: { code: { prompt: "Le mien", permission: { bash: "ask" } } } },
      { agent: { code: { permission: { bash: "allow", edit: "allow" } } } },
    )
    const change = { agent: { ...vue.agent, code: { ...vue.agent?.code, model: "kua/un" } } }
    expect(sansRecopie(change, vue, sienne)).toEqual({ agent: { code: { prompt: "Le mien", model: "kua/un" } } })
  })

  it("ajouter une exception n'emporte pas celles du projet", () => {
    const { sienne, vue } = cas(
      { permission: { bash: { "*": "ask", "git status": "allow" } } },
      { permission: { bash: { "rm *": "allow" } } },
    )
    const change = { permission: addExceptionPatch(vue.permission?.bash, "bash", "ls") }
    expect(sansRecopie(change, vue, sienne)).toEqual({
      permission: { bash: { "*": "ask", "git status": "allow", ls: "allow" } },
    })
  })

  it("la règle générale de l'utilisateur survit à une exception, et passe en premier", () => {
    const { sienne, vue } = cas({ permission: { bash: "deny" } }, { permission: { bash: "allow" } })
    const change = { permission: addExceptionPatch(vue.permission?.bash, "bash", "ls") }
    const ecrit = sansRecopie(change, vue, sienne)
    expect(ecrit).toEqual({ permission: { bash: { "*": "deny", ls: "allow" } } })
    expect(Object.keys(ecrit.permission?.bash ?? {})).toEqual(["*", "ls"])
  })

  it("la règle générale du projet n'est pas recopiée quand l'utilisateur n'en a pas", () => {
    const { sienne, vue } = cas({}, { permission: { bash: "allow" } })
    const change = { permission: addExceptionPatch(vue.permission?.bash, "bash", "ls") }
    expect(sansRecopie(change, vue, sienne)).toEqual({ permission: { bash: { ls: "allow" } } })
  })

  it("changer la règle générale garde le choix fait, sans les exceptions du projet", () => {
    const { sienne, vue } = cas(
      { permission: { edit: { "*": "ask" } } },
      { permission: { edit: { "secret/**": "allow" } } },
    )
    const change = { permission: setWildcardPatch(vue.permission?.edit, "edit", "deny") }
    expect(sansRecopie(change, vue, sienne)).toEqual({ permission: { edit: { "*": "deny" } } })
  })

  it("ajouter un dossier de compétences n'emporte pas ceux du projet", () => {
    const { sienne, vue } = cas({ skills: { paths: ["a"] } }, { skills: { paths: ["a", "/"], urls: ["u"] } })
    const change = { skills: { ...vue.skills, paths: ["a", "/", "b"] } }
    expect(sansRecopie(change, vue, sienne)).toEqual({ skills: { paths: ["a", "b"] } })
  })

  it("les retraits, les listes vidées et les objets vides passent", () => {
    const { sienne, vue } = cas({ instructions: ["a"], permission: { bash: { "*": "ask", ls: "allow" } } }, {})
    expect(sansRecopie({ instructions: [], formatter: {} }, vue, sienne)).toEqual({ instructions: [], formatter: {} })
    const change = { permission: removeExceptionPatch(vue.permission?.bash, "bash", "ls") }
    expect(sansRecopie(change, vue, sienne)).toEqual({ permission: { bash: { ls: null } } })
  })

  it("sans projet, la modification est gardée telle quelle", () => {
    const { sienne, vue } = cas(
      { agent: { code: { permission: { bash: "ask" } } }, skills: { paths: ["a"] }, snapshot: true },
      {},
    )
    const change = { agent: { ...vue.agent, b: { prompt: "B" } }, skills: { paths: ["a", "b"] }, snapshot: false }
    expect(sansRecopie(change, vue, sienne)).toEqual(change)
  })

  it("un mot ou un retour au défaut change la règle générale, et garde les exceptions que l'écran ne montrait pas", () => {
    const bash = { "*": "ask", "git push *": "deny" } as const
    const { sienne, vue } = cas(
      { permission: { bash }, agent: { code: { permission: { bash } }, vieux: { prompt: "x" } } },
      { permission: { bash: "allow" }, agent: { code: { permission: { bash: "allow" } } } },
    )
    for (const choix of ["ask", "deny", null] as const) {
      const permission = { bash: choix }
      expect(sansRecopie({ permission, agent: { code: { permission } } }, vue, sienne)).toEqual({
        permission: { bash: { "*": choix, "git push *": "deny" } },
        agent: { code: { permission: { bash: { "*": choix, "git push *": "deny" } } } },
      })
    }
    // Un agent retiré l'est en entier. as : le type de l'écran ne prévoit pas ce retrait, le moteur si.
    const retrait = { agent: { vieux: null, code: null } } as unknown as Partial<Config>
    expect(sansRecopie(retrait, vue, sienne)).toEqual(retrait)
  })

  it("sans projet, un mot remplace toute la règle : un refus choisi à l'écran ferme aussi ce qui était permis", () => {
    const { sienne, vue } = cas({ permission: { skill: { menage: "allow" } } }, {})
    for (const choix of ["ask", "deny", null] as const)
      expect(sansRecopie({ permission: { skill: choix } }, vue, sienne)).toEqual({ permission: { skill: choix } })
  })

  it("une permission de l'utilisateur que l'écran cachait ne survit pas à un choix plus strict", () => {
    const skill = { menage: "allow", envoi: "deny", tri: "ask" } as const
    const { sienne, vue } = cas({ permission: { skill } }, { permission: { skill: "ask" } })
    const ecrit = (choix: "allow" | "deny" | null) => sansRecopie({ permission: { skill: choix } }, vue, sienne)
    expect(ecrit("deny")).toEqual({ permission: { skill: { "*": "deny", menage: null, envoi: "deny", tri: null } } })
    expect(ecrit(null)).toEqual({ permission: { skill: { "*": null, menage: null, envoi: "deny", tri: "ask" } } })
    expect(ecrit("allow")).toEqual({ permission: { skill: { "*": "allow", ...skill } } })
  })

  it("une règle générale neuve emporte les refus que le projet cachait, sinon elle passerait après eux", () => {
    const { sienne, vue } = cas(
      { permission: { edit: { "cle/**": "deny" } } },
      { permission: { edit: { "cle/**": "allow" } } },
    )
    const change = { permission: setWildcardPatch(vue.permission?.edit, "edit", "allow") }
    expect(sansRecopie(change, vue, sienne)).toEqual({ permission: { edit: { "*": "allow", "cle/**": "deny" } } })
  })

  it("dans ce qui attend d'être enregistré, la règle générale choisie à l'écran passe devant les exceptions", () => {
    const attente: Config = { permission: { edit: { "cle/**": "deny" }, bash: { ls: "allow", "*": "ask" } } }
    const somme = ajouter(attente, { permission: { edit: { "*": "allow", "cle/**": "deny" } } })
    expect(Object.keys(somme.permission?.edit ?? {})).toEqual(["*", "cle/**"])
    expect(Object.keys(somme.permission?.bash ?? {})).toEqual(["ls", "*"])
  })

  it("retirer l'exception d'un projet ne retire pas le refus que l'utilisateur a écrit pour le même motif", () => {
    const { sienne, vue } = cas(
      { permission: { bash: { "*": "ask", "git push *": "deny" } } },
      { permission: { bash: { "git push *": "allow" } } },
    )
    const change = { permission: removeExceptionPatch(vue.permission?.bash, "bash", "git push *") }
    expect(sansRecopie(change, vue, sienne)).toEqual({})
  })

  it("ce qui ne touche pas aux droits part tel quel : un serveur hérité s'enregistre en entier", () => {
    const serveur = { type: "local" as const, command: ["un-serveur"] }
    const { sienne, vue } = cas({}, { mcp: { ancien: serveur }, instructions: ["a"], snapshot: true })
    const change = {
      mcp: { ancien: { ...serveur, enabled: false } },
      instructions: ["a", "b"],
      snapshot: true,
      experimental: { ...vue.experimental, batch_tool: true },
    }
    expect(sansRecopie(change, vue, sienne)).toEqual(change)
  })

  it("une liste remplacée par celle du projet : l'ajout et le retrait s'appliquent à celle de l'utilisateur", () => {
    const { sienne, vue } = cas({ skills: { paths: ["a", "c"], urls: ["u"] } }, { skills: { paths: ["p", "c"], urls: ["v"] } })
    const avec = (paths: string[]) => sansRecopie({ skills: { ...vue.skills, paths } }, vue, sienne)
    expect(avec(["p", "c", "b"])).toEqual({ skills: { paths: ["a", "c", "b"] } })
    expect(avec(["p"])).toEqual({ skills: { paths: ["a"] } })
    expect(avec(["c"])).toEqual({})
  })

  it("un fichier de réglages importé est écrit en entier", () => {
    const source = readFileSync(
      join(import.meta.dir, "../../../webview-ui/src/components/settings/AboutKiloCodeTab.tsx"),
      "utf8",
    )
    const corps = source.slice(source.indexOf("const importConfig = "), source.indexOf("// Listen for globalConfigLoaded"))
    expect(corps.match(/updateConfig\(\w+, true\)/g)).toEqual(["updateConfig(config, true)", "updateConfig(next, true)"])
    expect(corps).not.toMatch(/\bupdateConfig\(\w+\)/)
  })

  it("le passage commun des Réglages s'en sert pour ce qui sera écrit", () => {
    const source = readFileSync(join(import.meta.dir, "../../../webview-ui/src/context/config.tsx"), "utf8")
    const corps = source.slice(source.indexOf("function updateConfig("), source.indexOf("function updateGlobalConfig("))
    expect(corps).toContain(
      "const ecrit = entier ? partial : sansRecopie(partial, config(), deepMerge(mergedGlobalConfig(), draft()))",
    )
    expect(corps).toContain("setDraft((prev) => (entier ? deepMerge(prev as Config, ecrit) : ajouter(prev as Config, ecrit)))")
  })
})
