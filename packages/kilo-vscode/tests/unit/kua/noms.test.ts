// kua_change: fichier propre à Kua (M1, « les noms du moteur »).
// L'extension range ses fichiers à côté de ceux du moteur, sous « kua » (plans, copies isolées,
// avatars, réglages globaux lus), jamais sous « kilo », et lance l'exécutable `bin/kua`.
// Coutures : les fonctions de Kilo qui calculent ces chemins (plansDir, poolHome, avatar,
// globalFiles) sous des XDG jetables, et ServerManager pour le chemin du moteur.
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import type * as vscode from "vscode"
import { plansDir } from "../../../src/documents/document-reader"
import { poolHome } from "../../../src/agent-manager/pool/home"
import { avatar } from "../../../src/agent-manager/project/avatar"
import { globalFiles } from "../../../src/kilo-provider/config-file"
import { ServerManager } from "../../../src/services/cli-backend/server-manager"
import { nomsKua } from "../../../src/kua/marque"
import { translate } from "../../../src/services/i18n"
import { t as texteServeur } from "../../../src/services/cli-backend/i18n"
import { dict as hoteEn } from "../../../src/services/i18n/en"
import { dict as serveurEn } from "../../../src/services/cli-backend/i18n/en"
import { dict as serveurFr } from "../../../src/services/cli-backend/i18n/fr"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as gestionnaireEn } from "../../../webview-ui/agent-manager/i18n/en"
import dictionnaireFr from "../../../webview-ui/src/context/language-dictionaries/fr"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"
import { modeleKua } from "../../../webview-ui/src/kua/textes"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"

const VARIABLES = ["XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"] as const
const avant = new Map(VARIABLES.map((nom) => [nom, process.env[nom]]))
let racine = ""
let appel: ReturnType<typeof spyOn<typeof globalThis, "fetch">>

beforeEach(() => {
  racine = fs.mkdtempSync(path.join(os.tmpdir(), "kua-noms-ext-"))
  process.env.XDG_DATA_HOME = path.join(racine, "data")
  process.env.XDG_CACHE_HOME = path.join(racine, "cache")
  process.env.XDG_CONFIG_HOME = path.join(racine, "config")
  appel = spyOn(globalThis, "fetch").mockImplementation(() => Promise.reject(new Error("réseau interdit")))
})

afterEach(() => {
  appel.mockRestore()
  for (const [nom, valeur] of avant) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
  fs.rmSync(racine, { recursive: true, force: true })
})

function sansKilo(chemin: string) {
  expect(chemin).toContain(`${path.sep}kua${path.sep}`)
  expect(chemin).not.toMatch(/[\\/]kilo([\\/]|$)/)
}

function depot(organisation: string): string {
  const dossier = fs.mkdtempSync(path.join(racine, "depot-"))
  fs.mkdirSync(path.join(dossier, ".git"))
  fs.writeFileSync(
    path.join(dossier, ".git", "config"),
    `[remote "origin"]\n\turl = git@github.com:${organisation}/projet.git\n`,
  )
  return dossier
}

describe("kua noms extension", () => {
  it("plans : sous XDG_DATA_HOME/kua/plans", () => {
    expect(plansDir()).toBe(path.join(racine, "data", "kua", "plans"))
    sansKilo(plansDir())
  })

  it("copies isolées : sous XDG_DATA_HOME/kua/worktree-pool", () => {
    expect(poolHome()).toBe(path.join(racine, "data", "kua", "worktree-pool"))
    sansKilo(poolHome())
  })

  it("avatars : lus sous XDG_CACHE_HOME/kua, jamais sous kilo", () => {
    const kua = path.join(racine, "cache", "kua", "project-avatars")
    const kilo = path.join(racine, "cache", "kilo", "project-avatars")
    fs.mkdirSync(kua, { recursive: true })
    fs.mkdirSync(kilo, { recursive: true })
    fs.writeFileSync(path.join(kua, "kua-noms-a.png"), "png")
    fs.writeFileSync(path.join(kilo, "kua-noms-b.png"), "png")
    expect(avatar(depot("Kua-Noms-A"))).toBe(`data:image/png;base64,${Buffer.from("png").toString("base64")}`)
    // échec : l'avatar resté sous l'ancien dossier kilo n'est pas lu
    expect(avatar(depot("Kua-Noms-B"))).toBeUndefined()
  })

  it("réglages globaux : lus sous XDG_CONFIG_HOME/kua, l'ancien dossier kilo ignoré", () => {
    fs.mkdirSync(path.join(racine, "config", "kua"), { recursive: true })
    fs.mkdirSync(path.join(racine, "config", "kilo"), { recursive: true })
    fs.writeFileSync(path.join(racine, "config", "kua", "kilo.jsonc"), "{}")
    fs.writeFileSync(path.join(racine, "config", "kilo", "kilo.json"), "{}")
    const fichiers = globalFiles().map((entree) => entree.file)
    expect(fichiers).toContain(path.join(racine, "config", "kua", "kilo.jsonc"))
    for (const fichier of fichiers) expect(fichier).not.toContain(path.join(racine, "config", "kilo"))
  })

  it("le moteur lancé est bin/kua de l'extension", () => {
    // as : seul extensionPath est lu par getCliPath ; getCliPath est privé, lu pour l'essai
    const contexte = { extensionPath: path.join(racine, "extension") } as unknown as vscode.ExtensionContext
    const gestionnaire = new ServerManager(contexte) as unknown as { getCliPath(): string }
    const attendu = process.platform === "win32" ? "kua.exe" : "kua"
    expect(gestionnaire.getCliPath()).toBe(path.join(racine, "extension", "bin", attendu))
  })

  it("aucun dossier ou fichier temporaire de l'extension ne commence par « kilo »", () => {
    // Couture : les sources de l'extension, lues telles quelles (hors essais et doubles d'essai).
    const src = path.resolve(import.meta.dir, "..", "..", "..", "src")
    const fichiers: string[] = []
    const parcourir = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const chemin = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (e.name !== "__tests__" && e.name !== "test") parcourir(chemin)
        } else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) fichiers.push(chemin)
      }
    }
    parcourir(src)
    for (const a of ["agent-manager/GitOps.ts", "agent-manager/pr/PRActions.ts", "speech-to-text/capture.ts", "services/browser-automation/settings.ts"])
      expect(fichiers.some((f) => f.endsWith(a))).toBe(true)
    const fautifs: string[] = []
    for (const f of fichiers)
      fs.readFileSync(f, "utf8")
        .split("\n")
        .forEach((l, i) => {
          if (/tmpdir\(\)\s*,\s*["'`]kilo/.test(l)) fautifs.push(`${path.relative(src, f)}:${i + 1}`)
        })
    expect(fautifs).toEqual([])
  })
})

// Les textes affichés (chantier 1.6). Coutures : le filtre `nomsKua`, `modeleKua` (le modèle que lit le `t` du
// panneau, avant l'insertion des paramètres), et les `t` de l'extension sur ses vrais dictionnaires.
const base: Record<string, string> = { ...appEn, ...uiEn, ...kiloEn }
const anglais: Record<string, string> = { ...base, ...gestionnaireEn }
const panneau: Record<"en" | "fr", Record<string, string>> = { en: anglais, fr: dictionnaireFr(base) }

// Les seules mentions gardées : des noms que l'utilisateur tape ou retrouve tels quels sur son disque.
const EXCEPTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bkilo\.jsonc?\b/g, "fichier de réglages, lu sous ce nom par le moteur"],
  [/\bopencode\.jsonc?\b/g, "fichier de réglages hérité, lu sous ce nom par le moteur"],
  [/\.(?:kilocode|kilo|opencode)\b/g, "dossiers de réglages sur le disque"],
  [/\bKILO_CONFIG(?:_DIR)?\b/g, "variables d'environnement"],
  [/\bkilo import\b/g, "commande collée par l'utilisateur"],
  [/\$\(kilo-logo\)/g, "identifiant d'une icône, jamais lu comme un texte"],
]

function fautes(textes: Record<string, string>): string[] {
  return Object.entries(textes)
    .filter(([, texte]) => {
      const reste = EXCEPTIONS.reduce((s, [motif]) => s.replace(motif, ""), texte)
      return /kilo|opencode|vs ?code|microsoft/i.test(reste)
    })
    .map(([cle, texte]) => `${cle} : ${texte}`)
}

describe("kua textes", () => {
  it("filtre : chaque nom est remplacé", () => {
    expect(nomsKua("Kilo Code is here. Kilo waits.")).toBe("Kua is here. Kua waits.")
    expect(nomsKua("À propos de Kilo Code")).toBe("À propos de Kua")
    expect(nomsKua("Open in VS Code")).toBe("Open in Kua")
    expect(nomsKua("Restart Visual Studio Code, Microsoft VS Code or VSCode")).toBe("Restart Kua, Kua or Kua")
    expect(nomsKua("OpenCode")).toBe("Kua")
    expect(nomsKua("Kilo'yu aç, VS Code-Fenster, Kiloの設定")).toBe("Kua'yu aç, Kua-Fenster, Kuaの設定")
  })

  it("filtre : un service de Kilo perd la marque au lieu d'en inventer un de Kua", () => {
    expect(nomsKua("Kilo Gateway, Kilo Cloud, Kilo Pass")).toBe("Gateway, Cloud, Pass")
    expect(nomsKua("BYOK via Kilo's Gateway")).toBe("BYOK via Gateway")
    expect(nomsKua("Kilo Remote: Connected")).toBe("Remote: Connected")
  })

  it("filtre : les noms techniques restent", () => {
    for (const texte of [
      "kilo.jsonc",
      "Home .kilo config, .kilocode, .opencode",
      "inside the .kilo/worktrees folder",
      "opencode.json",
      "KILO_CONFIG and KILO_CONFIG_DIR",
      "kilo import",
      "https://kilo.ai/docs and https://github.com/Kilo-Org/kilocode",
      "Kilo.ai",
      "Kilo-Org",
      "$(kilo-logo)",
      "command:kilo-code.new.settingsButtonClicked",
      "kilocode:attention.done",
    ]) {
      expect(nomsKua(texte)).toBe(texte)
    }
  })

  it("filtre : un texte sans ces noms ne change pas, les paramètres non plus", () => {
    expect(nomsKua("Open a folder. Kilobytes: {{count}}")).toBe("Open a folder. Kilobytes: {{count}}")
    expect(nomsKua("{{Kilo}} / {{ VS Code }} in Kilo")).toBe("{{Kilo}} / {{ VS Code }} in Kua")
    expect(nomsKua("")).toBe("")
  })

  it("panneau : aucun texte français ou anglais ne nomme Kilo, OpenCode, VS Code ni Microsoft", () => {
    for (const langue of ["en", "fr"] as const) {
      const vus = Object.fromEntries(
        Object.keys(panneau[langue]).map((cle) => [cle, modeleKua(langue, cle, panneau[langue], anglais) ?? ""]),
      )
      expect(Object.keys(vus).length).toBeGreaterThan(1000)
      expect(fautes(vus)).toEqual([])
    }
  })

  it("extension : aucun texte français ou anglais ne nomme Kilo, OpenCode, VS Code ni Microsoft", () => {
    for (const langue of ["en", "fr"] as const) {
      const hote = Object.fromEntries(Object.keys(hoteEn).map((cle) => [cle, translate(langue, cle)]))
      const serveur = langue === "fr" ? { ...serveurEn, ...serveurFr } : serveurEn
      expect(fautes(hote)).toEqual([])
      const affiches = Object.entries(serveur).map(([cle, texte]) => [cle, nomsKua(texte)])
      expect(fautes(Object.fromEntries(affiches))).toEqual([])
    }
    expect(translate("fr", "kilocode:attention.done")).toBe("Kua a terminé la tâche.")
    expect(texteServeur("remote.connected")).not.toContain("Kilo")
  })

  it("une phrase réécrite vaut en français et en anglais ; les autres langues gardent la leur, filtrée", () => {
    const cle = "profile.pass.meter"
    const allemand = { [cle]: "Monatliche Kilo Pass-Nutzung" }
    expect(modeleKua("fr", cle, panneau.fr, anglais)).toBe("Consommation mensuelle")
    expect(modeleKua("en", cle, panneau.en, anglais)).toBe("Monthly usage")
    expect(modeleKua("de", cle, allemand, anglais)).toBe("Monatliche Pass-Nutzung")
  })

  it("une clé inconnue n'a pas de modèle", () => {
    expect(modeleKua("fr", "cle.qui.n.existe.pas", panneau.fr, anglais)).toBeUndefined()
    expect(modeleKua("fr", "toString", {}, {})).toBeUndefined()
  })

  it("une valeur de paramètre contenant « Kilo » ressort telle quelle", () => {
    const valeur = "/Users/Kilo/VS Code/Kilo Code"
    const modele = modeleKua("fr", "settings.config.openFailed", panneau.fr, anglais) ?? ""
    const texte = resolveTemplate(modele, { scope: "global", message: valeur })
    expect(texte).toContain("configuration Kua global")
    expect(texte).toContain(valeur)
    expect(translate("en", "mcp.auth.browserFailed", { name: "Kilo" })).toContain("for Kilo.")
  })
})
