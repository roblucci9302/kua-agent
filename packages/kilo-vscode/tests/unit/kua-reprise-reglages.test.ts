// kua_change: essais de Kua. « Reprendre mes réglages » : ce qui est lu chez l'autre éditeur, ce qui est ajouté chez Kua,
// ce qui est laissé, la sauvegarde et l'annulation. Couture : `lireSource`, `preparer`, `ecrire`, `annuler`.
import { afterEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { annuler, ecrire as poser } from "../../src/kua/reprise-reglages/ecriture"
import { ajouter, lireJsonc } from "../../src/kua/reprise-reglages/jsonc"
import { lireSource, preparer } from "../../src/kua/reprise-reglages/reprise"
import { dossierKua, dossiersConnus, sourcesPresentes } from "../../src/kua/reprise-reglages/sources"
import type { Themes } from "../../src/kua/reprise-reglages/types"
import { decor, ecrire, extension, lire, ranger } from "./kua/decor-reprise"

const AUCUN_THEME: Themes = { couleurs: [], icones: [], produit: [] }
/** Forme neutre : lettres et chiffres mêlés, aucune marque d'un vrai fournisseur. */
const FACTICE = "zz9Qk3Lm7Pp2Xv8Rt4"
const QUAND = new Date("2026-12-29T10:00:00Z")

function scene() {
  const d = decor()
  const source = dossiersConnus("linux", d.maison)[0]!
  fs.mkdirSync(source.utilisateur, { recursive: true })
  const chez = (nom: string) => path.join(source.utilisateur, nom)
  const kua = (nom: string) => path.join(d.kua, nom)
  const reprendre = (themes = AUCUN_THEME) => {
    const lu = lireSource(source)
    const prepare = preparer(lu, d.kua, themes)
    const ecrits = prepare.fichiers.map((changement) => poser(changement, QUAND))
    return { lu, prepare, ecrits: ecrits.flatMap((e) => (e ? [e] : [])), laisses: [...lu.laisses, ...prepare.laisses] }
  }
  return { ...d, source, chez, kua, reprendre }
}

const json = (chemin: string) => lireJsonc(lire(chemin))?.valeur
const raisons = (laisses: Array<{ nom: string; raison: string }>) => laisses.map((l) => `${l.nom} ${l.raison}`).sort()

afterEach(ranger)

describe("kua reprise reglages", () => {
  it("reprend réglages, raccourcis, extraits et extensions d'une source ordinaire", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), { "editor.fontSize": 14, "files.autoSave": "afterDelay" })
    ecrire(s.chez("keybindings.json"), [{ key: "cmd+k", command: "a.b" }])
    ecrire(s.chez("snippets/javascript.json"), { boucle: { prefix: "pour", body: ["for (;;) {}"] } })
    extension(s.source.extensions, "editeur.outil")
    const { lu, ecrits, laisses } = s.reprendre()
    expect(json(s.kua("settings.json"))).toEqual({ "editor.fontSize": 14, "files.autoSave": "afterDelay" })
    expect(json(s.kua("keybindings.json"))).toEqual([{ key: "cmd+k", command: "a.b" }])
    expect(json(s.kua("snippets/javascript.json"))).toEqual({ boucle: { prefix: "pour", body: ["for (;;) {}"] } })
    expect(lu.extensions.map((e) => e.id)).toEqual(["editeur.outil"])
    expect(ecrits.map((e) => e.ajoutes)).toEqual([2, 1, 1])
    expect(laisses).toEqual([])
  })

  it("un réglage déjà posé dans Kua gagne, et les commentaires de Kua restent", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), { "editor.fontSize": 14, "editor.tabSize": 2 })
    ecrire(s.kua("settings.json"), '{\n  // ma taille\n  "editor.fontSize": 18 // grande\n}\n')
    const { laisses } = s.reprendre()
    expect(lire(s.kua("settings.json"))).toContain("// ma taille")
    expect(lire(s.kua("settings.json"))).toContain("// grande")
    expect(json(s.kua("settings.json"))).toEqual({ "editor.fontSize": 18, "editor.tabSize": 2 })
    expect(raisons(laisses)).toEqual(["editor.fontSize deja"])
  })

  it("un raccourci identique n'est pas doublé, et une touche déjà prise dans Kua est gardée", () => {
    const s = scene()
    ecrire(s.chez("keybindings.json"), [
      { key: "cmd+k", command: "a.b" },
      { key: "cmd+j", command: "autre.chose" },
      { key: "cmd+l", command: "c.d" },
      { key: "cmd+l", command: "c.d" },
    ])
    ecrire(s.kua("keybindings.json"), [
      { command: "a.b", key: "cmd+k" },
      { key: "cmd+j", command: "a.moi" },
    ])
    const { laisses } = s.reprendre()
    expect(json(s.kua("keybindings.json"))).toEqual([
      { command: "a.b", key: "cmd+k" },
      { key: "cmd+j", command: "a.moi" },
      { key: "cmd+l", command: "c.d" },
    ])
    expect(raisons(laisses)).toEqual(["a.b deja", "autre.chose touche"])
  })

  it("un extrait de même nom est laissé, les autres sont ajoutés", () => {
    const s = scene()
    ecrire(s.chez("snippets/mes.code-snippets"), { un: { body: "source" }, deux: { body: "neuf" } })
    ecrire(s.kua("snippets/mes.code-snippets"), { un: { body: "à moi" } })
    const { laisses } = s.reprendre()
    expect(json(s.kua("snippets/mes.code-snippets"))).toEqual({ un: { body: "à moi" }, deux: { body: "neuf" } })
    expect(raisons(laisses)).toEqual(["un deja"])
  })

  it("les clés interdites sont laissées et nommées, jusque dans un bloc de langage", () => {
    const s = scene()
    const interdites = [
      "telemetry.telemetryLevel",
      "update.mode",
      "security.workspace.trust.enabled",
      "extensions.autoUpdate",
      "http.proxy",
      "http.proxyStrictSSL",
      "remote.SSH.path",
      "github.copilot.enable",
      "cursor.cpp",
      "kua.essai",
      "kilo-code.new.model",
      "workbench.enterprise.name",
      "http.noProxy",
      "chat.disableAIFeatures",
      "chat.tools.autoApprove",
      "mcp.servers",
      "workbench.enableExperiments",
      "workbench.settings.enableNaturalLanguageSearch",
      "task.allowAutomaticTasks",
      "terminal.integrated.env.osx",
      "terminal.integrated.automationProfile.linux",
    ]
    ecrire(s.chez("settings.json"), {
      ...Object.fromEntries(interdites.map((cle) => [cle, "x"])),
      "[markdown]": { "editor.wordWrap": "on", "cursor.autre": true },
    })
    ecrire(s.chez("keybindings.json"), [{ key: "cmd+i", command: "-github.copilot.generate" }])
    const { laisses } = s.reprendre()
    expect(json(s.kua("settings.json"))).toEqual({ "[markdown]": { "editor.wordWrap": "on" } })
    expect(fs.existsSync(s.kua("keybindings.json"))).toBe(false)
    expect(laisses.map((l) => l.nom).sort()).toEqual([...interdites, "cursor.autre", "-github.copilot.generate"].sort())
    expect(new Set(laisses.map((l) => l.raison))).toEqual(new Set(["interdit"]))
  })

  it("une clé interdite écrite en objets imbriqués est laissée aussi", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), {
      security: { workspace: { trust: { enabled: false } } },
      mcp: { servers: { outil: { command: "un-programme" } } },
      "terminal.integrated": { env: { osx: { PATH: "/ailleurs" } } },
      "git.path": "/usr/bin/git",
    })
    const { laisses } = s.reprendre()
    expect(json(s.kua("settings.json"))).toEqual({ "git.path": "/usr/bin/git" })
    expect(raisons(laisses)).toEqual(["mcp interdit", "security interdit", "terminal.integrated interdit"])
  })

  it("un mot de passe simple, un en-tête, une adresse à jeton et une clé intérieure sont des secrets", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), {
      "base.connexions": [{ nom: "locale", password: "postgres" }],
      "client.entetes": { Authorization: `Bearer ${FACTICE}` },
      "client.autres": [{ name: "Authorization", value: `Basic ${FACTICE}` }],
      "alerte.adresse": `https://exemple.test/services/${FACTICE}/envoi`,
      "base.adresse": "postgres://moi:postgres@localhost:5432/essai",
      "hotes.connus": { [`https://moi:${FACTICE}@exemple.test`]: true },
    })
    const { laisses } = s.reprendre()
    expect(fs.existsSync(s.kua("settings.json"))).toBe(false)
    expect(new Set(laisses.map((l) => l.raison))).toEqual(new Set(["secret"]))
    expect(laisses).toHaveLength(6)
    expect(JSON.stringify(laisses)).not.toContain(FACTICE)
  })

  it("des réglages ordinaires ne sont pas pris pour des secrets", () => {
    const s = scene()
    const ordinaires = {
      "json.schemas": [{ fileMatch: ["*.a.json"], url: "https://json.schemastore.org/draft-07/package.json" }],
      "workbench.colorCustomizations": { "symbolIcon.keyForeground": "#a1b2c3d4", "editor.background": "#101010" },
      "editor.tokenColorCustomizations": { comments: "#6a9955" },
      "outil.serveur": "http://localhost:8080/chemin@2",
      "outil.motDePasse.password": "${env:MOT_DE_PASSE}",
      "outil.askForPassword": true,
      "files.associations": { "*.env.exemple": "dotenv" },
    }
    ecrire(s.chez("settings.json"), ordinaires)
    const { laisses } = s.reprendre()
    expect(laisses).toEqual([])
    expect(json(s.kua("settings.json"))).toEqual(ordinaires)
  })

  it("un raccourci posé dans Kua garde son effet : autre condition, autre ordre, début d'une suite, retrait", () => {
    const s = scene()
    const aMoi = [
      { key: "cmd+j", command: "a.moi", when: "editorFocus" },
      { key: "cmd+shift+k", command: "b.moi" },
      { key: "ctrl+k ctrl+s", command: "c.moi" },
      { key: "cmd+u", command: "-d.retire" },
      { key: "cmd+i", command: "g.texte", args: { texte: "à moi" } },
    ]
    ecrire(s.chez("keybindings.json"), [
      { key: "cmd+j", command: "autre.condition", when: "editorTextFocus" },
      { key: "cmd+j", command: "-a.moi" },
      { command: "-b.moi" },
      { key: "cmd+i", command: "g.texte", args: { texte: "autre" } },
      { key: "Shift+Meta+K", command: "autre.ordre" },
      { key: "ctrl+k", command: "autre.debut" },
      { key: "cmd+u", command: "d.retire" },
      { key: "cmd+j cmd+l", command: "autre.suite" },
      { key: "cmd+shift+j", command: "e.libre" },
      { key: "ctrl+k ctrl+t", command: "f.libre" },
    ])
    ecrire(s.kua("keybindings.json"), aMoi)
    const { laisses } = s.reprendre()
    expect(json(s.kua("keybindings.json"))).toEqual([
      ...aMoi,
      { key: "cmd+shift+j", command: "e.libre" },
      { key: "ctrl+k ctrl+t", command: "f.libre" },
    ])
    expect(raisons(laisses)).toEqual([
      "-a.moi touche",
      "-b.moi touche",
      "autre.condition touche",
      "autre.debut touche",
      "autre.ordre touche",
      "autre.suite touche",
      "d.retire touche",
      "g.texte touche",
    ])
  })

  it("un secret factice est laissé et jamais nommé par sa valeur", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), {
      "monOutil.apiKey": FACTICE,
      "monOutil.environnement": { MON_JETON_TOKEN: FACTICE },
      "monOutil.adresse": `https://moi:${FACTICE}@exemple.test/depot`,
      "editor.fontFamily": "Menlo, Monaco",
    })
    const { laisses } = s.reprendre()
    expect(json(s.kua("settings.json"))).toEqual({ "editor.fontFamily": "Menlo, Monaco" })
    expect(raisons(laisses)).toEqual([
      "monOutil.adresse secret",
      "monOutil.apiKey secret",
      "monOutil.environnement secret",
    ])
    expect(JSON.stringify(laisses)).not.toContain(FACTICE)
  })

  it("un fichier abîmé arrête sa partie seulement, chez la source comme chez Kua", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), '{ "editor.fontSize": ')
    ecrire(s.chez("keybindings.json"), [{ key: "cmd+k", command: "a.b" }])
    ecrire(s.chez("snippets/a.json"), { un: { body: "x" } })
    ecrire(s.kua("snippets/a.json"), "{ abîmé")
    const { laisses } = s.reprendre()
    expect(json(s.kua("keybindings.json"))).toEqual([{ key: "cmd+k", command: "a.b" }])
    expect(lire(s.kua("snippets/a.json"))).toBe("{ abîmé")
    expect(fs.existsSync(s.kua("settings.json"))).toBe(false)
    expect(raisons(laisses)).toEqual(["a.json abime", "settings.json abime"])
  })

  it("un lien symbolique et un fichier de plus de 5 Mo sont laissés et dits", () => {
    const s = scene()
    ecrire(path.join(s.racine, "ailleurs.json"), { "editor.fontSize": 14 })
    fs.symlinkSync(path.join(s.racine, "ailleurs.json"), s.chez("settings.json"))
    ecrire(s.chez("keybindings.json"), `[]${" ".repeat(5 * 1024 * 1024)}`)
    const { laisses, ecrits } = s.reprendre()
    expect(ecrits).toEqual([])
    expect(raisons(laisses)).toEqual(["keybindings.json gros", "settings.json lien"])
  })

  it("une source absente n'est pas proposée, et le dossier de Kua n'est jamais une source", () => {
    const d = decor()
    expect(sourcesPresentes("linux", d.maison, d.kua)).toEqual([])
    const [code, curseur] = dossiersConnus("linux", d.maison)
    fs.mkdirSync(curseur!.utilisateur, { recursive: true })
    expect(sourcesPresentes("linux", d.maison, d.kua).map((s) => s.id)).toEqual(["cursor"])
    fs.mkdirSync(code!.utilisateur, { recursive: true })
    expect(sourcesPresentes("linux", d.maison, code!.utilisateur).map((s) => s.id)).toEqual(["cursor"])
  })

  it("les dossiers cherchés sur macOS, Linux et Windows", () => {
    const table = (systeme: NodeJS.Platform) => dossiersConnus(systeme, "/m").map((s) => [s.utilisateur, s.extensions])
    const attendu = (base: string) =>
      [
        ["Code", ".vscode"],
        ["Cursor", ".cursor"],
        ["VSCodium", ".vscode-oss"],
      ].map(([nom, cache]) => [path.join("/m", base, nom!, "User"), path.join("/m", cache!, "extensions")])
    expect(table("darwin")).toEqual(attendu("Library/Application Support"))
    expect(table("linux")).toEqual(attendu(".config"))
    expect(table("win32")).toEqual(attendu("AppData/Roaming"))
  })

  it("le thème n'est repris que s'il est fourni par l'éditeur ou par une extension reprise", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), {
      "workbench.colorTheme": "Nuit",
      "workbench.iconTheme": "icones-absentes",
      "workbench.preferredDarkColorTheme": "De base",
    })
    extension(s.source.extensions, "editeur.theme", { themes: [{ label: "%nom%" }] })
    ecrire(path.join(s.source.extensions, "editeur.theme-1.0.0", "package.nls.json"), { nom: "Nuit" })
    const lu = lireSource(s.source)
    expect(lu.extensions[0]?.themes.couleurs).toEqual(["Nuit"])
    const { laisses } = s.reprendre({ couleurs: ["Nuit", "De base"], icones: [], produit: [] })
    expect(json(s.kua("settings.json"))).toEqual({
      "workbench.colorTheme": "Nuit",
      "workbench.preferredDarkColorTheme": "De base",
    })
    expect(raisons(laisses)).toEqual(["workbench.iconTheme theme"])
  })

  it("extensions : les retirées sont ignorées, les écartées dites avec leur raison", () => {
    const s = scene()
    for (const id of ["a.bon", "GitHub.copilot", "anysphere.outil", "ms-python.vscode-pylance", "kilocode.Kilo-Code", "a.parti"])
      extension(s.source.extensions, id)
    ecrire(path.join(s.source.extensions, ".obsolete"), { "a.parti-1.0.0": true })
    ecrire(path.join(s.source.extensions, "casse-1.0.0", "package.json"), "{")
    ecrire(path.join(s.source.extensions, "drole-1.0.0", "package.json"), { publisher: "a b", name: "../c" })
    const lu = lireSource(s.source)
    expect(lu.extensions.map((e) => e.id).sort()).toEqual(["a.bon"])
    expect(raisons(lu.laisses)).toEqual([
      "GitHub.copilot copilot",
      "anysphere.outil cursor",
      "casse-1.0.0 abime",
      "drole-1.0.0 abime",
      "kilocode.Kilo-Code agent",
      "ms-python.vscode-pylance microsoft",
    ])
  })

  it("les fichiers de Kua sont sauvegardés à côté, et annuler les remet", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), { "editor.tabSize": 2 })
    ecrire(s.chez("keybindings.json"), [{ key: "cmd+k", command: "a.b" }])
    const avant = '{ "editor.fontSize": 18 }\n'
    ecrire(s.kua("settings.json"), avant)
    const { ecrits } = s.reprendre()
    const copie = ecrits[0]?.copie
    expect(path.dirname(copie!)).toBe(s.kua(""))
    expect(path.basename(copie!)).toStartWith("settings.json.avant-reprise-2026-12-29")
    expect(lire(copie!)).toBe(avant)
    expect(annuler(ecrits).changes).toEqual([])
    expect(lire(s.kua("settings.json"))).toBe(avant)
    expect(fs.existsSync(s.kua("keybindings.json"))).toBe(false)
  })

  it("annuler laisse un fichier qui a changé depuis la reprise, et remet les autres", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), { "editor.tabSize": 2 })
    ecrire(s.chez("keybindings.json"), [{ key: "cmd+k", command: "a.b" }])
    const { ecrits } = s.reprendre()
    ecrire(s.kua("settings.json"), '{ "moi": 1 }')
    expect(annuler(ecrits).changes).toEqual([s.kua("settings.json")])
    expect(lire(s.kua("settings.json"))).toBe('{ "moi": 1 }')
    expect(fs.existsSync(s.kua("keybindings.json"))).toBe(false)
  })

  it("un fichier changé entre la lecture et l'écriture n'est pas écrasé", () => {
    const s = scene()
    ecrire(s.chez("settings.json"), { "editor.tabSize": 2 })
    ecrire(s.kua("settings.json"), "{}")
    const [changement] = preparer(lireSource(s.source), s.kua(""), AUCUN_THEME).fichiers
    ecrire(s.kua("settings.json"), '{ "moi": 1 }')
    expect(poser(changement!, QUAND)).toBeUndefined()
    expect(lire(s.kua("settings.json"))).toBe('{ "moi": 1 }')
    expect(fs.readdirSync(s.kua(""))).toEqual(["settings.json"])
  })

  it("lit les commentaires et les virgules finales sans toucher aux chaînes", () => {
    const texte = '\uFEFF// tête\n{ /* a */ "u": "http://x/*y*/", "v": ",}", "g": "\\"//", "l": [1, 2,], }\n'
    expect(lireJsonc(texte)?.valeur).toEqual({ u: "http://x/*y*/", v: ",}", g: '"//', l: [1, 2] })
    expect(lireJsonc("{ /* jamais fermé }")).toBeUndefined()
    expect(lireJsonc('{ "a": 1 } {')).toBeUndefined()
  })

  it("insère dans un fichier absent, plein de commentaires, ou qui finit par une virgule", () => {
    const cas = [
      [null, '{ "b": 2 }'],
      ["// rien que ceci\n", '{ "b": 2 }'],
      ['{\n  "a": 1, // fin\n}\n', '{ "a": 1, "b": 2 }'],
      ['{\n  "a": 1 // fin\n}\n', '{ "a": 1, "b": 2 }'],
      ['{ "a": 1 }', '{ "a": 1, "b": 2 }'],
    ] as const
    for (const [avant, attendu] of cas) {
      const apres = ajouter(avant, "{}", ['"b": 2'])
      expect(lireJsonc(apres)?.valeur).toEqual(JSON.parse(attendu))
      if (avant?.includes("//")) expect(apres).toContain("//")
    }
  })

  it("le dossier de Kua se déduit du rangement de l'extension, et la source n'est jamais modifiée", () => {
    expect(dossierKua(path.join("/p", "User", "globalStorage", "kua.agent"))).toBe(path.join("/p", "User"))
    const s = scene()
    const contenu = '{ "editor.tabSize": 2, } // à moi\n'
    ecrire(s.chez("settings.json"), contenu)
    s.reprendre()
    expect(lire(s.chez("settings.json"))).toBe(contenu)
    expect(fs.readdirSync(s.source.utilisateur)).toEqual(["settings.json"])
  })
})
