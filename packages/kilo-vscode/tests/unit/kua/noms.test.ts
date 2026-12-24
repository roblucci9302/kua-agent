// kua_change: fichier propre à Kua (M1, « les noms du moteur »).
// L'extension range ses fichiers à côté de ceux du moteur, sous « kua » (plans, copies isolées,
// avatars, réglages globaux lus), jamais sous « kilo », et lance l'exécutable `bin/kua`.
// Coutures : les fonctions de Kilo qui calculent ces chemins (plansDir, poolHome, avatar,
// globalFiles) sous des XDG jetables, et ServerManager pour le chemin du moteur.
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import ts from "typescript"
import type * as vscode from "vscode"
import { plansDir } from "../../../src/documents/document-reader"
import { poolHome } from "../../../src/agent-manager/pool/home"
import { avatar } from "../../../src/agent-manager/project/avatar"
import { globalFiles } from "../../../src/kilo-provider/config-file"
import { ServerManager } from "../../../src/services/cli-backend/server-manager"
import { AutocompleteStatusBar } from "../../../src/services/autocomplete/AutocompleteStatusBar"
import { getAutocompleteModel } from "../../../src/shared/autocomplete-models"
import { nomsKua } from "../../../src/kua/marque"
import { providerIcon } from "../../../webview-ui/src/components/settings/provider-catalog"
import { nativeTitle } from "../../../src/kilo-provider/native-tab-title"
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
import { titreSaisi, titreSession } from "../../../webview-ui/src/kua/titre"
import { chercherParTitre } from "../../../webview-ui/src/kua/recherche"
import { filterSessions } from "../../../webview-ui/src/hooks/file-mention-utils"
import { dict as appDa } from "../../../webview-ui/src/i18n/da"
import { dict as appNo } from "../../../webview-ui/src/i18n/no"
import { firstOrderedTitle } from "../../../webview-ui/agent-manager/tab-order"
import { dict as appFr } from "../../../webview-ui/src/i18n/fr"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"
import { nommeAutreProduit } from "../../../../../kua/noms-interdits"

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

function fautes(textes: Record<string, string>): string[] {
  return Object.entries(textes)
    .filter(([, texte]) => nommeAutreProduit(texte))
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

  it("extension : les textes propres à Kua ont un repli en anglais, et le titre d'onglet dit Kua", () => {
    expect(translate("fr", "kua.code.ajouter")).toBe("Ajouter à Kua")
    expect(translate("en", "kua.code.ajouter")).toBe("Add to Kua")
    expect(translate("de", "kua.code.ajouter")).toBe("Add to Kua")
    expect(nativeTitle(null)).toBe("Kua")
  })

  it("manifeste : le script filtre les textes affichés et rien d'autre", () => {
    const depot = path.resolve(import.meta.dir, "../../../../..")
    const origine: unknown = JSON.parse(
      fs.readFileSync(path.join(depot, "packages/kilo-vscode/package.json"), "utf8"),
    )
    const copie = path.join(racine, "package.json")
    fs.writeFileSync(copie, JSON.stringify(origine, null, 2))
    const lancement = Bun.spawnSync([process.execPath, path.join(depot, "kua/filtrer-manifeste.ts"), copie])
    expect(lancement.exitCode).toBe(0)

    // Les mots-clés ont leur règle : ceux d'un autre produit tombent (« kua textes manifeste livré »).
    const horsMotsCles = (lues: ReturnType<typeof feuilles>) => lues.filter((f) => !f.cle.startsWith("keywords."))
    // M4b-3 : les entrées d'autocomplétion tombent à la construction (« kua restes de kilo ») ; le reste est comparé.
    const saisie = "kilo-code.new.autocomplete."
    const sansSaisie = JSON.parse(JSON.stringify(origine), (_, valeur: unknown) => {
      if (Array.isArray(valeur)) return valeur.filter((v) => !String(v?.command ?? "").startsWith(saisie))
      if (typeof valeur !== "object" || valeur === null) return valeur
      return Object.fromEntries(Object.entries(valeur).filter(([cle]) => !cle.startsWith(saisie)))
    })
    const avant = horsMotsCles(feuilles(sansSaisie))
    const apres = horsMotsCles(feuilles(JSON.parse(fs.readFileSync(copie, "utf8"))))
    expect(apres.map((f) => f.cle)).toEqual(avant.map((f) => f.cle))
    expect(apres.filter((f) => !f.affiche)).toEqual(avant.filter((f) => !f.affiche))
    const affiches = apres.filter((f) => f.affiche)
    expect(affiches.length).toBeGreaterThan(100)
    expect(fautes(Object.fromEntries(affiches.map((f) => [f.cle, String(f.valeur)])))).toEqual([])
  })

  it("sources : aucune chaîne écrite en dur ne nomme Kilo ni VS Code, sauf les exceptions écrites", () => {
    const trouvees = marquesDansLesSources()
    expect(trouvees.fichiers).toBeGreaterThan(500)
    const permises = Object.entries(MARQUES_ECRITES).flatMap(([fichier, { textes }]) =>
      textes.map((texte) => `${fichier} :: ${texte}`),
    )
    // Dans les deux sens : un oubli ou une reprise de Kilo rougit, une exception devenue inutile aussi.
    expect([...new Set(trouvees.textes)].sort()).toEqual(permises.sort())
  })

  it("panneau et extension : tout lien vers Kilo est masqué, sauf les exceptions écrites", () => {
    const paquet = path.resolve(import.meta.dir, "../../..")
    const fichiers = ["src", "webview-ui"].flatMap((dossier) =>
      fs
        .readdirSync(path.join(paquet, dossier), { recursive: true, encoding: "utf8" })
        .map((nom) => `${dossier}/${nom.split(path.sep).join("/")}`)
        .filter((nom) => /\.tsx?$/.test(nom) && !/i18n|stories|node_modules|dist\/|\.test\./.test(nom)),
    )
    const vus = new Map(fichiers.map((nom) => [nom, visible(fs.readFileSync(path.join(paquet, nom), "utf8"))]))
    expect(vus.size).toBeGreaterThan(300)

    // Un composant masqué en entier garde ses liens : personne ne doit plus l'afficher.
    for (const nom of COMPOSANTS_MASQUES) {
      expect([...vus].filter(([, source]) => source.includes(`<${nom}`)).map(([fichier]) => fichier)).toEqual([])
    }

    const restes = [...vus].flatMap(([fichier, source]) => {
      if (COMPOSANTS_MASQUES.some((nom) => fichier.endsWith(`/${nom}.tsx`))) return []
      const liens = liensAffiches(source)
      return liens.length ? [[fichier, liens] as const] : []
    })
    expect(Object.fromEntries(restes)).toEqual(
      Object.fromEntries(Object.entries(LIENS_PERMIS).map(([fichier, permis]) => [fichier, permis.liens])),
    )
  })

  it("logo : chaque fichier de logo chargé par l'extension porte le logo de Kua", () => {
    const icones = path.resolve(import.meta.dir, "../../../assets/icons")
    const lire = (nom: string) => fs.readFileSync(path.join(icones, nom))
    for (const [charge, kua] of LOGOS) expect([charge, lire(charge).equals(lire(kua))]).toEqual([charge, true])
    // Les deux tuiles de « Relais » (design-system § 4.17), aux jetons clair puis sombre, sans le jaune de Kilo.
    for (const [nom, haut] of [["kua-light.svg", "#3e3f44"], ["kua-dark.svg", "#ffffff"]] as const) {
      const svg = lire(nom).toString("utf8")
      expect(svg).toContain('viewBox="0 0 48 48"')
      expect(svg).toContain('x="4" y="4" width="27" height="27" rx="8.5"')
      expect(svg).toContain('x="17" y="17" width="27" height="27" rx="8.5"')
      expect(svg).toContain(`stop-color="${haut}"`)
      expect(svg.toLowerCase()).not.toContain("#ffdd00")
    }
  })

  it("logo : aucune source affichée ne dessine ni n'anime la marque de Kilo, sauf les exceptions écrites", () => {
    const paquet = path.resolve(import.meta.dir, "../../..")
    const vus = ["src", "webview-ui"].flatMap((dossier) =>
      fs
        .readdirSync(path.join(paquet, dossier), { recursive: true, encoding: "utf8" })
        .map((nom) => `${dossier}/${nom.split(path.sep).join("/")}`)
        .filter((nom) => /\.tsx?$/.test(nom) && !/i18n|stories|node_modules|dist\/|\.test\./.test(nom))
        .map((nom) => [nom, visible(fs.readFileSync(path.join(paquet, nom), "utf8"))] as const),
    )
    expect(vus.length).toBeGreaterThan(300)
    const marque = /kilo-yellow\.lottie|var\(--kilo-yellow|kilo-icon-font|<AnimatedKiloLogo\b|\$\(kilo-logo\)/
    const restes = vus.filter(([, source]) => marque.test(source)).map(([nom]) => nom)
    expect(restes).toEqual(Object.keys(MARQUES_PERMISES))
  })

  it("logo : le fournisseur de Kilo prend le pictogramme générique, et le logo ne tourne plus au survol", () => {
    expect(providerIcon("kilo")).toBe("synthetic")
    const css = fs.readFileSync(path.resolve(import.meta.dir, "../../../webview-ui/src/styles/welcome.css"), "utf8")
    expect(css).not.toContain("rotate(90deg)")
  })

  it("barre d'état : le nom « Kua » à la place de l'icône de police, dans toutes les langues", () => {
    const cle = "kilocode:autocomplete.statusBar.enabled"
    expect(translate("en", cle)).toBe("Kua · Autocomplete")
    expect(translate("fr", cle)).toBe("Kua · Saisie automatique")
    for (const langue of ["ar", "de", "ja", "zh", "zht"]) {
      expect(translate(langue, cle)).toStartWith("Kua · ")
      expect(translate(langue, cle)).not.toContain("$(")
    }
  })

  it("refus : les deux formes du moteur sont traduites, tout autre message reste intact", async () => {
    const moteur = fs.readFileSync(
      path.resolve(import.meta.dir, "../../../../core/src/v1/permission.ts"),
      "utf8",
    )
    // Si l'amont change sa phrase, la traduction ne prend plus : l'essai le dit.
    expect(moteur).toContain(`"${REFUS}."`)
    expect(moteur).toContain(`\`${REFUS} with the following feedback: \${this.feedback}\``)

    const { traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const t = (langue: "en" | "fr") => (cle: string, params?: Record<string, string | number | boolean>) =>
      resolveTemplate(modeleKua(langue, cle, panneau[langue], anglais) ?? cle, params)
    const message = "lance plutôt les essais : Kilo {{x}}\nsur deux lignes"
    expect(traduireRefus(`${REFUS}.`, t("fr"))).toBe("Tu as refusé cette action.")
    expect(traduireRefus(`${REFUS}.`, t("en"))).toBe("You denied this action.")
    expect(traduireRefus(`${REFUS} with the following feedback: ${message}`, t("fr"))).toBe(
      `Tu as refusé cette action, avec ce message : ${message}`,
    )
    expect(traduireRefus(`${REFUS} with the following feedback: ${message}`, t("en"))).toBe(
      `You denied this action with this message: ${message}`,
    )
    expect(traduireRefus("ENOENT: no such file or directory", t("fr"))).toBeUndefined()
    expect(traduireRefus(`bash: ${REFUS}.`, t("fr"))).toBeUndefined()
    // Sans dictionnaire de Kua (autre hôte que le panneau), le texte du moteur reste.
    expect(traduireRefus(`${REFUS}.`, (cle: string) => cle)).toBeUndefined()

    const carte = fs.readFileSync(
      path.resolve(import.meta.dir, "../../../../kilo-ui/src/components/message-part.tsx"),
      "utf8",
    )
    expect(carte).toContain("traduireRefus(cleaned, i18n.t)")
  })

  it("refus : le message d'une carte d'erreur sans titre se replie au lieu d'être coupé à droite", () => {
    const styles = fs.readFileSync(
      path.resolve(import.meta.dir, "../../../../kilo-ui/src/styles/kua/kua-carte-erreur.css"),
      "utf8",
    )
    expect(styles).toMatch(
      /\[data-component="tool-error"\] > \[data-slot="message-part-tool-error-message"\] \{[^}]*flex: 1 1 0;/,
    )
  })
})

const LIEN_KILO = /https?:\/\/(?:(?:[\w-]+\.)*(?:kilo|kilocode)\.ai|(?:www\.)?(?:github\.com\/Kilo-Org|reddit\.com\/r\/kilocode))[^"'`\s)<]*/g

const REFUS = "The user rejected permission to use this specific tool call"

// Fichier chargé par l'extension ou son manifeste (nom de Kilo, gardé) → fichier de Kua dont il porte le contenu.
const LOGOS = [
  ["kilo-light.svg", "kua-light.svg"],
  ["kilo-dark.svg", "kua-dark.svg"],
  ["kilo-light.png", "kua-light.png"],
  ["kilo-dark.png", "kua-dark.png"],
  ["logo-outline-black.png", "kua-icone.png"],
] as const

const MARQUES_PERMISES: Record<string, string> = {
  "webview-ui/src/components/brand/AnimatedKiloLogo.tsx":
    "composant de Kilo gardé pour suivre l'amont ; plus monté nulle part (essai ci-dessus)",
}

// Ouverts seulement par un bouton masqué.
const COMPOSANTS_MASQUES = ["FeedbackDialog", "MarketplaceContribute"]

const LIENS_PERMIS: Record<string, { raison: string; liens: string[] }> = {
  "src/kilo-provider/config-file.ts": {
    raison: "identifiant du schéma de configuration, pas un lien montré",
    liens: ["https://app.kilo.ai/config.json"],
  },
  "src/services/autocomplete/AutocompleteServiceManager.ts": {
    raison: "crédits du compte (argent) : se traite avec les comptes",
    liens: ["https://app.kilo.ai/credits"],
  },
  "webview-ui/src/components/profile/ProfileView.tsx": {
    raison: "compte, crédits et abonnement (argent) : se traite avec les comptes",
    liens: ["https://app.kilo.ai/profile", "https://app.kilo.ai/credits", "https://kilo.ai/pricing/kilo-pass"],
  },
}

// Le code sans ses commentaires ni ses parties masquées : `<Show when={false}>` et `...(false ? [ … ] : [])`.
function visible(source: string): string {
  const code = source.replace(/^\s*(?:\/\/|\/\*|\*|\{\/\*).*$/gm, "").replace(/\.\.\.\(\s*false\s*\?\s*\[[\s\S]*?\]\s*:\s*\[\]\s*\)/g, "")
  const debut = code.indexOf("<Show when={false}>")
  if (debut < 0) return code
  const balises = /<Show\b|<\/Show>/g
  balises.lastIndex = debut
  let ouverts = 0
  for (let balise = balises.exec(code); balise; balise = balises.exec(code)) {
    ouverts += balise[0] === "</Show>" ? -1 : 1
    if (ouverts === 0) return visible(code.slice(0, debut) + code.slice(balises.lastIndex))
  }
  return code
}

// Un lien rangé dans une constante n'est affiché que si la constante sert hors des parties masquées.
function liensAffiches(source: string): string[] {
  return [...source.matchAll(LIEN_KILO)].flatMap((trouve) => {
    const avant = source.slice(0, trouve.index)
    const constante = /\bconst (\w+) = ["'`]$/.exec(avant)?.[1]
    if (constante && source.match(new RegExp(`\\b${constante}\\b`, "g"))?.length === 1) return []
    return [trouve[0]]
  })
}

// Champs du manifeste que VS Code montre à l'utilisateur ; tout le reste est lu par du code.
const CHAMPS_AFFICHES = new Set([
  "title",
  "shortTitle",
  "contextualTitle",
  "category",
  "description",
  "markdownDescription",
  "deprecationMessage",
  "markdownDeprecationMessage",
  "enumDescriptions",
  "markdownEnumDescriptions",
  "enumItemLabels",
  "label",
])
const CHAMPS_DE_VALEUR = new Set(["default", "enum", "examples", "const", "configurationDefaults"])

function feuilles(noeud: unknown, chemin: string[] = []): Array<{ cle: string; valeur: unknown; affiche: boolean }> {
  if (typeof noeud === "object" && noeud !== null) {
    return Object.entries(noeud).flatMap(([nom, fils]) => feuilles(fils, [...chemin, nom]))
  }
  const noms = chemin.filter((nom) => !/^\d+$/.test(nom))
  const champ = noms.at(-1) ?? ""
  const affiche =
    chemin.join(".") === "description" ||
    (noms[0] === "contributes" &&
      !noms.some((nom) => CHAMPS_DE_VALEUR.has(nom)) &&
      (CHAMPS_AFFICHES.has(champ) || (champ === "name" && noms[1] === "views")))
  return [{ cle: chemin.join("."), valeur: noeud, affiche }]
}

// Les chaînes des sources, lues par l'analyseur de TypeScript : littéraux, morceaux de gabarits et textes JSX. Les
// commentaires, les imports et les arguments des journaux n'en sont pas ; les dictionnaires (i18n) sont filtrés à
// la lecture et ont leurs propres essais.
const JOURNAL = /^(console\.\w+|(this\.|deps\.|opts\.|ctx\.|host\.)?(log|logger|trace|warn|debug)(\.\w+)?|.*\.(appendLine|log))$/
const AUTRE_MARQUE = /(?<![A-Za-z0-9_./\\$-])(Kilo ?[Cc]ode(?![A-Za-z0-9_.-])|VSCodium)/

function marquesDansLesSources(): { fichiers: number; textes: string[] } {
  const paquets = path.resolve(import.meta.dir, "../../../..")
  const noms = ["kilo-vscode/src", "kilo-vscode/webview-ui", "kilo-ui/src"].flatMap((dossier) =>
    fs
      .readdirSync(path.join(paquets, dossier), { recursive: true, encoding: "utf8" })
      .map((nom) => `${dossier}/${nom.split(path.sep).join("/")}`)
      .filter((nom) => /\.tsx?$/.test(nom))
      .filter((nom) => !/i18n|stories|node_modules|dist\/|\.test\.|\.spec\.|__tests__|src\/test\//.test(nom)),
  )
  const textes = noms.flatMap((nom) => {
    const code = fs.readFileSync(path.join(paquets, nom), "utf8")
    const source = ts.createSourceFile(nom, code, ts.ScriptTarget.Latest, true)
    const trouves: string[] = []
    const lire = (noeud: ts.Node) => {
      if (ts.isImportDeclaration(noeud) || ts.isExportDeclaration(noeud)) return
      if (ts.isCallExpression(noeud) && JOURNAL.test(noeud.expression.getText(source))) return
      const texte = ts.isStringLiteralLike(noeud) || ts.isJsxText(noeud)
        ? noeud.text
        : ts.isTemplateExpression(noeud)
          ? [noeud.head.text, ...noeud.templateSpans.map((morceau) => morceau.literal.text)].join("{{x}}")
          : undefined
      if (texte !== undefined && (nomsKua(texte) !== texte || AUTRE_MARQUE.test(texte))) {
        trouves.push(`${nom} :: ${texte.trim().replace(/\s+/g, " ").slice(0, 60)}`)
      }
      ts.forEachChild(noeud, lire)
    }
    lire(source)
    return trouves
  })
  return { fichiers: noms.length, textes }
}

const MARQUES_ECRITES: Record<string, { raison: string; textes: string[] }> = {
  "kilo-ui/src/components/message-part.tsx": {
    raison: "nom du thème de coloration, jamais affiché",
    textes: [
      "Kilo",
    ],
  },
  "kilo-vscode/src/kua/marque.ts": {
    raison: "motifs du filtre lui-même",
    textes: [
      "(?:Kilo Code|Kilo|OpenCode|(?:Microsoft )?Visual Studio Code",
      "Kilo(?:['’]s)?[ -](?=(?:Gateway|Pass|Cloud|Remote|Go|Swarm|A",
    ],
  },
  "kilo-vscode/src/review-utils.ts": {
    raison: "préfixe d'un message de journal",
    textes: [
      "Kilo",
    ],
  },
  "kilo-vscode/src/agent-manager/setup-script-template.ts": {
    raison: "filtré à la lecture (nomsKua, SetupScriptService.ts)",
    textes: [
      "# Kilo Code Worktree Setup Script # This script runs before ",
      "#!/bin/sh # Kilo Code Worktree Setup Script # This script ru",
    ],
  },
  "kilo-vscode/src/agent-manager/continue-cloud.ts": {
    raison: "nuage de Kilo, qui demande un compte que Kua n'a pas (KUA.md)",
    textes: [
      "Kilo Cloud created part of the workspace. Retry to finish.",
      "Kilo Cloud is still completing the workspace. Retry shortly.",
      "Kilo Cloud is temporarily unavailable. Retry.",
      "Kilo Cloud needs balance for this worktree. Add balance, the",
      "Kilo Cloud rejected the request.",
      "Kilo Cloud returned an invalid response. Retry with the same",
      "Kilo credentials are unavailable. Retry.",
      "Sign in to Kilo with session sync enabled, then retry.",
      "Sign in to Kilo, then retry.",
    ],
  },
  "kilo-vscode/webview-ui/src/components/profile/ProviderUsageCards.tsx": {
    raison: "compte et abonnement de Kilo (KUA.md)",
    textes: [
      "Kilo",
      "Kilo Gateway",
      "Kilo Pass",
    ],
  },
  "kilo-vscode/src/shared/provider-model.ts": {
    raison: "fournisseur « Kilo Gateway » (KUA.md)",
    textes: [
      "Kilo Gateway",
    ],
  },
}

// Tant que le modèle n'a pas donné de titre, le moteur écrit « New session - <date ISO> » (session.ts,
// isDefaultTitle) : la donnée ne change pas, seul l'affichage la traduit.
describe("kua textes titres de session", () => {
  const principal = "New session - 2026-12-23T10:11:12.345Z"
  const enfant = "Child session - 2026-12-23T10:11:12.345Z"

  it("le titre par défaut s'affiche traduit, sans date, pour les deux préfixes", () => {
    expect(titreSession(principal, "Nouvelle session")).toBe("Nouvelle session")
    expect(titreSession(enfant, "Nouvelle session")).toBe("Nouvelle session")
  })

  it("tout autre titre ressort inchangé, même s'il commence comme le titre par défaut", () => {
    for (const titre of [
      "New session",
      "New session - mon projet",
      "New session - 2026-12-23",
      "New session - 2026-12-23T10:11:12Z",
      `${principal} (fork #1)`,
      ` ${principal}`,
      "Corriger le bouton",
      "",
    ]) {
      expect(titreSession(titre, "Nouvelle session")).toBe(titre)
    }
    expect(titreSession(undefined, "Nouvelle session")).toBeUndefined()
  })

  it("renommer sans rien changer rend le titre d'origine, jamais le texte traduit", () => {
    expect(titreSaisi("Nouvelle session", principal, "Nouvelle session")).toBe(principal)
    expect(titreSaisi("Mon titre", principal, "Nouvelle session")).toBe("Mon titre")
    expect(titreSaisi("Nouvelle session", "Ancien titre", "Nouvelle session")).toBe("Nouvelle session")
  })

  it("une copie isolée sans titre donné ne prend pas le titre par défaut pour nom", () => {
    const sessions = [
      { id: "a", title: principal },
      { id: "b", title: "Corriger le bouton" },
    ]
    expect(firstOrderedTitle(sessions, ["a", "b"], "ma-branche")).toBe("Corriger le bouton")
    expect(firstOrderedTitle(sessions.slice(0, 1), ["a"], "ma-branche")).toBe("ma-branche")
    expect(firstOrderedTitle(sessions.slice(0, 1), undefined, "ma-branche")).toBe("ma-branche")
  })

  it("la notification de l'hôte a son texte, et le panneau écrit « Nouvelle session »", () => {
    expect(translate("fr", "kua.session.nouvelle")).toBe("Nouvelle session")
    expect(translate("de", "kua.session.nouvelle")).toBe("New session")
    expect(appFr["sidebar.session.newSession"]).toBe("Nouvelle session")
  })
})

describe("kua textes après relecture", () => {
  it("l'infobulle de l'autocomplétion ne nomme pas Kilo, même par le nom du fournisseur", () => {
    const { provider, label } = getAutocompleteModel(null, null)
    expect(nommeAutreProduit(provider)).toBe(true)
    const compteurs = { totalSessionCost: 0, completionCount: 0, sessionStartTime: 0 }
    const barre = new AutocompleteStatusBar({ enabled: true, model: label, provider, ...compteurs })
    barre.render()
    const { tooltip } = barre.statusBar
    const texte = typeof tooltip === "object" ? tooltip.value : tooltip
    expect(texte).toContain(label)
    expect(texte).toContain("Gateway")
    expect(nommeAutreProduit(texte ?? "")).toBe(false)
  })

  const defaut = "New session - 2026-12-23T10:11:12.345Z"

  it("le génitif danois et norvégien de VS Code est filtré", () => {
    expect(nomsKua("VS Codes visningssprog")).toBe("Kuas visningssprog")
    expect(nomsKua("VS Codeserver")).toBe("VS Codeserver")
    for (const dictionnaire of [appDa, appNo]) {
      const texte = nomsKua(dictionnaire["settings.language.description"])
      expect(texte).toContain("Kuas ")
      expect(texte).not.toContain("VS Code")
    }
  })

  it("l'adresse du serveur de transcription est annoncée au-dessus, là où est le champ", () => {
    const cle = "settings.models.speechToText.disabledDescription"
    expect(modeleKua("fr", cle, {}, {})).toContain("ci-dessus")
    expect(modeleKua("en", cle, {}, {})).toContain("above")
  })

  it("la recherche porte sur le titre affiché", () => {
    const sessions = [
      { id: "a", title: defaut, updated: 2 },
      { id: "b", title: "Corriger le bouton", updated: 1 },
    ]
    const affiche = (session: { title: string }) => titreSession(session.title, "Nouvelle session")
    expect(chercherParTitre(sessions, "Nouvelle", affiche)).toEqual([sessions[0]])
    expect(chercherParTitre(sessions, "2026", affiche)).toEqual([])
    expect(chercherParTitre(sessions, "", affiche)).toEqual(sessions)
    expect(filterSessions(sessions, "Nouvelle", "Nouvelle session")).toEqual([sessions[0]])
    expect(filterSessions(sessions, "bouton", "Nouvelle session")).toEqual([sessions[1]])
  })

  it("les robots GitHub de Kilo ne prennent pas le logo de Kua", () => {
    const source = fs.readFileSync(
      path.resolve(import.meta.dir, "../../../webview-ui/agent-manager/pr/PRAvatar.tsx"),
      "utf8",
    )
    expect(source).not.toContain("kilo-light")
    expect(source).toContain("fallback={props.author}")
  })
})

// Le package.json relu dans la VSIX (kua/construire-extension.sh). Couture : kua/filtrer-manifeste.ts --verifier, lancé
// comme à la construction. Il ne se fie pas à ce que le filtre sait remplacer : tout « kilo », « opencode » ou
// « vs code » d'un texte affiché est refusé, sauf la liste d'exceptions.
describe("kua textes manifeste livré", () => {
  const depot = path.resolve(import.meta.dir, "../../../../..")
  const lancer = (...args: string[]) => {
    const fin = Bun.spawnSync([process.execPath, path.join(depot, "kua/filtrer-manifeste.ts"), ...args])
    return { code: fin.exitCode, erreurs: fin.stderr.toString() }
  }
  const ecrire = (manifeste: unknown) => {
    const chemin = path.join(fs.mkdtempSync(path.join(racine, "manifeste-")), "package.json")
    fs.writeFileSync(chemin, JSON.stringify(manifeste, null, 2))
    return chemin
  }
  const lire = (chemin: string): Record<string, unknown> => JSON.parse(fs.readFileSync(chemin, "utf8"))
  const kilo = () => lire(path.join(depot, "packages/kilo-vscode/package.json"))
  // Comme à la construction : l'identité de Kua, puis le filtre.
  const construit = () => {
    const chemin = ecrire({ ...kilo(), ...lire(path.join(depot, "kua/identite.json")) })
    expect(lancer(chemin).code).toBe(0)
    return chemin
  }
  const PETIT = {
    name: "agent",
    displayName: "Kua Agent",
    description: "Un agent",
    keywords: ["ai", "agent"],
    repository: { type: "git", url: "https://github.com/roblucci9302/kua-agent.git" },
    contributes: {
      commands: [{ command: "kilo-code.new.ouvrir", title: "Ouvrir" }],
      configuration: {
        title: "Kua",
        properties: {
          "kilo-code.new.moteur": {
            type: "string",
            default: "kilo",
            enum: ["opencode"],
            enumDescriptions: ["Le moteur"],
            description: "Lu dans kilo.jsonc et dans le dossier .kilo",
          },
        },
      },
      views: { "kilo-code-ActivityBar": [{ id: "kilo-code.SidebarProvider", name: "Agent" }] },
    },
  }

  it("accepte le manifeste de la construction, sans le modifier", () => {
    const chemin = construit()
    const avant = fs.readFileSync(chemin, "utf8")
    expect(lancer("--verifier", chemin)).toEqual({ code: 0, erreurs: "" })
    expect(fs.readFileSync(chemin, "utf8")).toBe(avant)
  })

  it("refuse le manifeste de Kilo et nomme chaque texte fautif, pas seulement le premier", () => {
    const { code, erreurs } = lancer("--verifier", ecrire(kilo()))
    expect(code).toBe(1)
    expect(erreurs).toContain("displayName : Kilo Code: AI Coding Agent")
    expect(erreurs).toContain("keywords : kilocode")
    expect(erreurs).toContain("repository.url : https://github.com/Kilo-Org/kilocode.git")
    expect(erreurs).toContain("contributes.commands.category : Kilo Code")
    expect(erreurs).toMatch(/contributes\.configuration\.properties\..*description : .*Kilo/)
  })

  it("ignore les identifiants, les commandes, les clés, les valeurs et les noms techniques gardés", () => {
    expect(lancer("--verifier", ecrire(PETIT))).toEqual({ code: 0, erreurs: "" })
  })

  it("refuse un nom d'autre produit dans chaque champ affiché", () => {
    const commandes = (title: string) => ({ ...PETIT.contributes, commands: [{ command: "a", title }] })
    const reglage = (champs: Record<string, unknown>) => ({
      ...PETIT.contributes,
      configuration: { properties: { cle: { type: "string", ...champs } } },
    })
    const cas: Array<[string, Record<string, unknown>]> = [
      ["displayName : Kilo Agent", { displayName: "Kilo Agent" }],
      ["description : Fait par Kilo", { description: "Fait par Kilo" }],
      ["keywords : Kilo Code", { keywords: ["ai", "Kilo Code"] }],
      ["keywords : open code", { keywords: ["open code"] }],
      ["repository : github:Kilo-Org/kilocode", { repository: "github:Kilo-Org/kilocode" }],
      ["contributes.commands.title : Ouvrir Kilo", { contributes: commandes("Ouvrir Kilo") }],
      ["contributes.views.v.name : Kilo", { contributes: { views: { v: [{ id: "a", name: "Kilo" }] } } }],
      ["cle.description : Réglage de Kilo", { contributes: reglage({ description: "Réglage de Kilo" }) }],
      ["cle.enumDescriptions : Avec VS Code", { contributes: reglage({ enumDescriptions: ["Avec VS Code"] }) }],
    ]
    for (const [attendu, change] of cas) {
      const { code, erreurs } = lancer("--verifier", ecrire({ ...PETIT, ...change }))
      expect([attendu, code]).toEqual([attendu, 1])
      expect(erreurs).toContain(attendu)
    }
  })

  it("refuse aussi ce que le filtre ne sait pas remplacer : minuscules et formes collées", () => {
    for (const texte of ["Propulsé par kilo", "Compatible opencode", "Ouvrir dans vscode", "VS CODE", "KiloCode"]) {
      const chemin = ecrire({ ...PETIT, description: texte })
      const { code, erreurs } = lancer("--verifier", chemin)
      expect([texte, code]).toEqual([texte, 1])
      expect(erreurs).toContain(`description : ${texte}`)
    }
  })

  it("construction : les mots-clés d'un autre produit tombent, les autres restent, et le dépôt est celui de Kua", () => {
    const { keywords, repository } = lire(construit())
    const origine = kilo().keywords as string[] // as : une liste de textes, contrôlée juste après
    expect(origine).toContain("kilocode")
    const tombes = ["kilo", "Kilo Code", "kilocode", "opencode", "open code"]
    expect(keywords).toEqual(origine.filter((mot) => !tombes.includes(mot)))
    expect(repository).toEqual({ type: "git", url: "https://github.com/roblucci9302/kua-agent.git" })
  })

  it("échoue sur un fichier absent, illisible ou qui n'est pas un manifeste, et sans fichier", () => {
    const casse = path.join(racine, "casse.json")
    fs.writeFileSync(casse, "{")
    expect(lancer("--verifier", path.join(racine, "absent.json")).code).not.toBe(0)
    expect(lancer("--verifier", casse).code).not.toBe(0)
    expect(lancer("--verifier", ecrire({ name: "agent" })).erreurs).toContain("Ce n'est pas le manifeste d'une extension")
    expect(lancer("--verifier").erreurs).toContain("Usage")
  })

  it("la construction relit le manifeste dans la VSIX, après l'avoir empaquetée", () => {
    const script = fs.readFileSync(path.join(depot, "kua/construire-extension.sh"), "utf8")
    const relu = script.search(/unzip -p "\$\{VSIX\}" extension\/package\.json > "(\$\{TRAVAIL\}\/[\w.-]+)"\nbun kua\/filtrer-manifeste\.ts --verifier "\1"/)
    expect(relu).toBeGreaterThan(script.indexOf("bun script/build.ts"))
  })
})
