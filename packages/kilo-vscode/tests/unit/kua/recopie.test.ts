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
import { sansRecopie } from "../../../webview-ui/src/kua/recopie"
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

  it("le passage commun des Réglages s'en sert pour ce qui sera écrit", () => {
    const source = readFileSync(join(import.meta.dir, "../../../webview-ui/src/context/config.tsx"), "utf8")
    const corps = source.slice(source.indexOf("function updateConfig("), source.indexOf("function updateGlobalConfig("))
    expect(corps).toContain("sansRecopie(partial, config(), deepMerge(mergedGlobalConfig(), draft()))")
    expect(corps).toContain("setDraft((prev) => deepMerge(prev as Config, ecrit))")
  })
})
