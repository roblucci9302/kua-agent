// Essai de Kua (M12b-2). Les Réglages montrent et modifient les autorisations de l'utilisateur, jamais la configuration
// mêlée : ce qu'un projet écrit ne s'enregistre pas chez lui, et ce qu'un projet cache ne s'efface pas.
import { describe, expect, it } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import * as gestes from "../../../webview-ui/src/components/settings/permission-utils"
import { erreurEnregistrement } from "../../../webview-ui/src/kua/serveur"
import { agentMontre, type Recue, sienne } from "../../../webview-ui/src/kua/siens"
import type { Config } from "../../../webview-ui/src/types/messages"
import { deepMerge } from "../../../webview-ui/src/utils/config-utils"
import { jouerCarte } from "./decor-carte"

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
    expect(agentMontre(muet, sienne(muet, {}), "relecteur", true)).toEqual(relecteur)
    const bavard = { ...deepMerge(melee(), { agent: { code: relecteur } }), siens: SIENS }
    const siennes = sienne(bavard, {})
    expect(agentMontre(bavard, siennes, "code", true)).toEqual({ ...relecteur, permission: { bash: "ask" } })
    expect(agentMontre(bavard, siennes, "pirate", true)).toEqual({})
    // Ce que la page enregistre part de là : rien de l'agent du projet n'y est.
    expect(siennes.agent).toEqual(SIENS.agent)
    expect(agentMontre(SIENS, sienne(SIENS, {}), "code", true)).toBe(SIENS.agent!.code!)
  })

  it("masqué et désactivé : ce que le moteur applique se voit, ce qu'il écarte ne se voit pas", () => {
    const voir = (utilisateur: Config, projet: Config, nom: string, construit = true) => {
      const config = { ...deepMerge(utilisateur, projet), siens: utilisateur }
      const { hidden, disable } = agentMontre(config, sienne(config, {}), nom, construit)
      return { hidden, disable }
    }
    const ote = (nom: string): Config => ({ agent: { [nom]: { hidden: true, disable: true } } })
    const rien = { hidden: undefined, disable: undefined }
    // Un agent de l'utilisateur : ce qu'il a écrit, rien d'autre.
    expect(voir({ agent: { relecteur: { model: "a/b" } } }, ote("relecteur"), "relecteur")).toEqual(rien)
    expect(voir(ote("relecteur"), { agent: { relecteur: { hidden: false, disable: false } } }, "relecteur")).toEqual({
      hidden: true,
      disable: true,
    })
    // Les agents de Kua plus fermés que « code » : jamais cachés ; retirés seulement si le moteur ne les a plus.
    for (const nom of ["ask", "plan", "orchestrator"]) {
      expect(voir({}, ote(nom), nom)).toEqual(rien)
      expect(voir({}, ote(nom), nom, false)).toEqual({ hidden: undefined, disable: true })
    }
    // Un agent du projet, ou un autre agent de Kua que l'utilisateur n'a pas réglé : le projet en décide vraiment.
    for (const nom of ["pirate", "debug"]) expect(voir({}, ote(nom), nom, false)).toEqual({ hidden: true, disable: true })
  })

  it("« build », l'ancien nom de « code » : l'agent que l'utilisateur a réglé ainsi ne se montre pas masqué", () => {
    const siens: Config = { agent: { build: { model: "a/b" } } }
    const config = { ...deepMerge(siens, { agent: { code: { hidden: true, disable: true } } }), siens }
    const { hidden, disable } = agentMontre(config, sienne(config, {}), "code", true)
    expect({ hidden, disable }).toEqual({ hidden: undefined, disable: undefined })
  })

  it("un refus d'enregistrer se dit dans la langue de l'utilisateur, avec le fichier en cause", () => {
    // Les phrases du moteur, écrites ici comme il les envoie : `opencode/src/kua/serveur-fichier.ts`.
    const moteur = lire("../opencode/src/kua/serveur-fichier.ts")
    for (const [morceau, erreur, fr, en] of [
      ["belongs to the open project", "Not saved: this MCP server belongs to the open project.", "projet", "project"],
      ["which cannot be changed from here", "Not saved: this MCP server is defined in /a/kilo.json, which cannot be changed from here.", "/a/kilo.json", "/a/kilo.json"],
      ["also sets this value", "Not saved: /a/kilo.json also sets this value.", "/a/kilo.json", "/a/kilo.json"],
      ["uses an older format", "Not saved: /a/mcp.json uses an older format that cannot hold this setting.", "/a/mcp.json", "/a/mcp.json"],
      ["your organization or administrator", "Not saved: this MCP server is set by your organization or administrator.", "organisation", "organization"],
      ["belongs to you", "Not saved: this MCP server belongs to you, so the project cannot change it.", "tes serveurs", "your own"],
    ] as const) {
      expect(moteur).toContain(morceau)
      const [enFrancais, enAnglais] = ["fr", "en"].map((langue) => erreurEnregistrement(erreur, langue))
      expect(enFrancais).toMatch(/^Pas enregistré/)
      expect(enFrancais).toContain(fr)
      expect(enAnglais).toMatch(/^Not saved/)
      expect(enAnglais).toContain(en)
    }
    const kilo = "Not saved: /a/kilo.jsonc takes precedence over /b/kilo.json. Remove or edit the conflicting value there."
    expect(erreurEnregistrement(kilo, "fr")).toBe("Pas enregistré : /a/kilo.jsonc l'emporte sur /b/kilo.json. Change la valeur dans /a/kilo.jsonc.")
    const variable = 'environment references are not allowed in project config: "{env:X}"'
    expect(erreurEnregistrement(variable, "fr")).toContain("{env:X}")
    expect(erreurEnregistrement(variable, "fr")).toMatch(/^Pas enregistré/)
    expect(erreurEnregistrement("autre chose", "fr")).toBe("autre chose")
  })

  for (const [cas, titre] of [
    ["experimental", "réglages expérimentaux : seul ce que l'utilisateur change s'enregistre"],
    ["dictee", "modèle de dictée : seul ce que l'utilisateur change s'enregistre"],
    ["modele-agent", "modèle d'un agent : la variante du projet n'efface pas celle de l'utilisateur"],
    ["modele-sous-agents", "modèle des sous-agents : rien des variantes du projet ne s'enregistre"],
    ["variante-sous-agents", "variante des sous-agents : celle que l'utilisateur a réglée pour son modèle reste"],
    ["page-agent", "page d'un agent : ni masqué ni désactivé par le projet, et le choix d'un modèle garde sa variante"],
    ["conservation", "vieilles conversations : la politique qui s'applique se voit, seul l'interrupteur s'enregistre"],
    ["conservation-duree", "vieilles conversations : changer la durée n'allume rien"],
    ["contexte", "contexte : ni la compaction ni les dossiers ignorés du projet ne s'enregistrent"],
    ["contexte-elagage", "contexte : élagage et limite effacée s'enregistrent seuls"],
    ["consignes", "consignes : la liste modifiée est celle de l'utilisateur"],
    ["fournisseurs", "fournisseurs désactivés : la liste modifiée est celle de l'utilisateur"],
    ["agent-de-depart", "masquer l'agent de départ du projet n'efface pas celui de l'utilisateur"],
    ["agent-de-depart-sien", "masquer l'agent de départ de l'utilisateur l'efface, quel que soit celui du projet"],
    ["serveur-projet", "serveur MCP du projet : la modification s'écrit dans le projet, sans rien de l'utilisateur"],
    ["serveur-projet-retrait", "serveur MCP du projet : une variable retirée s'efface du projet, et de l'écran"],
    ["serveur-jeton", "serveur MCP : ce qui est lu d'un fichier ne se montre pas, et ne repart pas à sa place"],
    ["serveur-sien", "serveur MCP de l'utilisateur : la modification s'écrit chez lui, variable retirée comprise"],
    ["serveur-allume", "serveur MCP du projet : allumé ou éteint, seul ce choix s'écrit, là où il compte"],
    ["commande", "commande : la variante du projet ne s'enregistre pas chez l'utilisateur"],
  ] as const)
    it(titre, async () => {
      const menus = { modules: /shared\/(ModelSelector|ThinkingSelector)$/, par: "doublure-choix" }
      await jouerCarte("reglages-siens", [cas], {}, menus)
    }, 60_000)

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
