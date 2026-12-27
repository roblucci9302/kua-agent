// kua_change: essais de Kua. Les Réglages, petits défauts vus à l'écran : chemins courts, fichier mal écrit, serveur qui ne
// démarre pas, noms des boutons à icône, curseur, mots simples.
import { afterEach, describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { cheminCourt } from "../../../src/kua/chemin"
import dictionnaireFr from "../../../webview-ui/src/context/language-dictionaries/fr"
import { erreurServeur } from "../../../webview-ui/src/kua/serveur"
import { modeleKua, texteKua } from "../../../webview-ui/src/kua/textes"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"

// vscode est remplacé par le préchargement commun (tests/setup/vscode-mock.ts).
const { KiloProvider } = await import("../../../src/KiloProvider")

const { handlePermissionResponse } = await import("../../../src/kilo-provider/handlers/permission-handler")
type PermissionContext = Parameters<typeof handlePermissionResponse>[0]

const racine = path.resolve(import.meta.dir, "../../..")
const lire = (fichier: string) => fs.readFileSync(path.join(racine, fichier), "utf8")

const { getConfiguration, openTextDocument, onDidSaveTextDocument } = vscode.workspace
const { showWarningMessage, showTextDocument, createOutputChannel } = vscode.window

afterEach(() => {
  Object.assign(vscode.workspace, { getConfiguration, openTextDocument, onDidSaveTextDocument })
  Object.assign(vscode.window, { showWarningMessage, showTextDocument, createOutputChannel })
})

type Avertissement = { path: string; message: string; detail?: string }

/** Ouvre un panneau face à un moteur qui rend ces avertissements ; l'utilisateur clique sur `clic`, ou sur le premier bouton. */
async function ouvrir(langue: string, liste: Avertissement[], clic?: string) {
  const vus = { annonces: [] as string[], boutons: [] as string[], ouverts: [] as string[], details: "" }
  Object.assign(vscode.workspace, {
    getConfiguration: () => ({ get: (cle: string) => (cle === "language" ? langue : undefined) }),
    openTextDocument: async (uri: { fsPath: string }) => {
      vus.ouverts.push(uri.fsPath)
      return { uri }
    },
  })
  Object.assign(vscode.window, {
    showWarningMessage: async (texte: string, ...boutons: string[]) => {
      vus.annonces.push(texte)
      vus.boutons.push(...boutons)
      return clic === undefined ? boutons[0] : boutons.find((un) => un === clic)
    },
    showTextDocument: async () => {},
    createOutputChannel: () => ({
      clear: () => {},
      show: () => {},
      appendLine: (texte: string) => (vus.details += texte),
    }),
  })
  const service = { getClient: () => ({ config: { warnings: async () => ({ data: liste }) } }) }
  // as : seuls le client et la lecture des avertissements servent ici.
  const panneau = new KiloProvider({} as never, service as never, undefined, {
    rootDirectory: () => "/projet",
  }) as unknown as { checkConfigWarnings: (origine: string) => Promise<void> }
  await panneau.checkConfigWarnings("essai")
  return vus
}

/** Comme le moteur : la phrase de `toWarning`, et le détail, qui recopie tout le fichier. */
const casse = (fichier: string): Avertissement => ({
  path: fichier,
  message: `Config file at ${fichier} is not valid JSON(C)`,
  detail: '--- JSONC Input ---\n{ "cle": "SECRET-DU-FICHIER",\n--- Errors ---',
})

/** Un fichier de l'utilisateur abîmé, dont la dernière version correcte sert. */
const abime: Avertissement = {
  path: "/maison/.config/kua/kilo.jsonc",
  message: "Config file at /maison/.config/kua/kilo.jsonc is not valid JSON(C): its last correct version is used",
  detail: "kua:reglages:copie",
}

interface EnMarche {
  handleReload: () => Promise<void>
  handleEvent: (evenement: { type: string; properties: object }, dossier: string) => void
}

/** Des panneaux ouverts face au même moteur, dont la liste d'avis change ; `relu` : il dit qu'il a relu les réglages. */
async function enMarche(langue: string, nombre: number) {
  const annonces: string[] = []
  const abonnes: ((document: { uri: { fsPath: string } }) => void)[] = []
  const moteur = { liste: [] as Avertissement[], panne: false, recharger: async () => {} }
  Object.assign(vscode.workspace, {
    getConfiguration: () => ({ get: (cle: string) => (cle === "language" ? langue : undefined) }),
    onDidSaveTextDocument: (abonne: (typeof abonnes)[number]) => {
      abonnes.push(abonne)
      return { dispose: () => {} }
    },
  })
  Object.assign(vscode.window, { showWarningMessage: async (texte: string) => void annonces.push(texte) })
  const warnings = async () => {
    if (moteur.panne) throw new Error("connexion perdue")
    return { data: moteur.liste }
  }
  const service = {
    getClient: () => ({ config: { warnings }, instance: { reload: () => moteur.recharger() } }),
    resolveEventSessionId: () => undefined,
  }
  const rien = async () => {}
  const panneaux = Array.from({ length: nombre }, () => {
    const panneau = new KiloProvider({} as never, service as never, undefined, { rootDirectory: () => "/projet" })
    // Ce que ces gestes relisent d'autre ne sert pas ici.
    Object.assign(panneau, {
      fetchAndSendConfig: rien,
      fetchAndSendConfigUpdated: rien,
      fetchAndSendAgents: rien,
      fetchAndSendProviders: rien,
      fetchAndSendSkills: rien,
      fetchAndSendCommands: rien,
    })
    // as : ces deux méthodes sont privées ; le service ne porte que ce que l'essai appelle.
    return panneau as unknown as EnMarche
  })
  const relu = async () => {
    for (const panneau of panneaux) panneau.handleEvent({ type: "global.config.updated", properties: {} }, "global")
    await Bun.sleep(0)
  }
  const enregistre = async (fsPath: string) => {
    for (const abonne of abonnes) abonne({ uri: { fsPath } })
    await Bun.sleep(0)
  }
  const recharge = async () => {
    await panneaux[0]?.handleReload()
    await Bun.sleep(0)
  }
  return { annonces, moteur, relu, enregistre, recharge }
}

const anglais: Record<string, string> = { ...appEn, ...uiEn, ...kiloEn }
const francais = dictionnaireFr(anglais)

describe("kua reglages : serveurs et textes", () => {
  it("un chemin se lit depuis le projet, sinon depuis le dossier personnel, sinon en entier", () => {
    expect(cheminCourt("/projet/.kilo/mcp.json", "/projet")).toBe(".kilo/mcp.json")
    expect(cheminCourt("/private/var/x/projet/a.json", "/var/x/projet/")).toBe("a.json")
    expect(cheminCourt("/Users/moi/.config/kua/kilo.jsonc", "/projet")).toBe("~/.config/kua/kilo.jsonc")
    expect(cheminCourt("/maison/a.json", "/projet", "/maison")).toBe("~/a.json")
    expect(cheminCourt("/projet-voisin/a.json", "/projet")).toBe("/projet-voisin/a.json")
    expect(cheminCourt("/Users/Shared/a.json", "")).toBe("/Users/Shared/a.json")
  })

  it("la phrase du moteur sur un fichier mal écrit est bien celle qui est reconnue", () => {
    expect(lire("../opencode/src/kilocode/config/config.ts")).toContain(
      "message: `Config file at ${err.data.path} is not valid JSON(C)`",
    )
  })

  it("un fichier mal écrit : quel fichier, ignoré, comment en sortir, un bouton, jamais le contenu", async () => {
    for (const [langue, ignore, sortir, bouton] of [
      ["fr", "l'ignore", "Recharger", "Ouvrir le fichier"],
      ["en", "ignores it", "Reload", "Open the file"],
    ] as const) {
      const vu = await ouvrir(langue, [casse("/projet/.kilo/kilo.jsonc")])
      expect(vu.annonces).toHaveLength(1)
      for (const mot of [".kilo/kilo.jsonc", ignore, sortir]) expect(vu.annonces[0]).toContain(mot)
      expect(vu.annonces[0]).not.toContain("/projet/")
      expect(vu.annonces[0]).not.toContain("not valid")
      expect(vu.annonces[0]).not.toContain("Config")
      expect(vu.boutons).toEqual([bouton])
      expect(vu.ouverts).toEqual(["/projet/.kilo/kilo.jsonc"])
      expect(vu.annonces[0] + vu.details).not.toContain("SECRET-DU-FICHIER")
    }
  })

  it("un fichier mal écrit chez l'utilisateur, avec d'autres avis : « ~/ », et le contenu reste hors des détails", async () => {
    const chez = path.join(os.homedir(), ".config", "kua", "kilo.jsonc")
    const liste = [casse(chez), casse("/projet/kilo.json"), { path: "/projet", message: "Unknown key" }]
    const vu = await ouvrir("fr", liste, "Voir les détails")
    expect(vu.annonces[0]).toContain("~/.config/kua/kilo.jsonc")
    expect(vu.boutons).toEqual(["Ouvrir le fichier", "Voir les détails"])
    expect(vu.ouverts).toEqual([])
    for (const dit of [chez, "/projet/kilo.json", "Unknown key"]) expect(vu.details).toContain(dit)
    expect(vu.details).not.toContain("SECRET-DU-FICHIER")
  })

  it("un fichier de l'utilisateur abîmé : la dernière version correcte sert, ou l'agent ne peut que lire", async () => {
    const chez = path.join(os.homedir(), ".config", "kua", "kilo.jsonc")
    const moteur = lire("../opencode/src/kua/reglages-illisibles.ts")
    for (const [langue, detail, mots, bouton] of [
      ["fr", "kua:reglages:copie", ["dernière version correcte", "derniers changements ne s'appliquent pas"], "Ouvrir le fichier"],
      ["en", "kua:reglages:copie", ["last correct version", "latest changes do not apply"], "Open the file"],
      ["fr", "kua:reglages:perdu", ["aucune version correcte", "que lire"], "Ouvrir le fichier"],
      ["en", "kua:reglages:perdu", ["no correct version", "only read"], "Open the file"],
    ] as const) {
      expect(moteur).toContain(JSON.stringify(detail))
      const vu = await ouvrir(langue, [{ path: chez, message: `Config file at ${chez} cannot be read`, detail }])
      for (const dit of ["~/.config/kua/kilo.jsonc", ...mots]) expect(vu.annonces[0]).toContain(dit)
      expect(vu.annonces[0]).not.toContain("kua:")
      expect(vu.boutons).toEqual([bouton])
      expect(vu.ouverts).toEqual([chez])
    }
  })

  it("un fichier de l'utilisateur vide, ou une référence introuvable : ce qui se passe, et comment en sortir", async () => {
    const chez = path.join(os.homedir(), ".config", "kua", "kilo.jsonc")
    const moteur = lire("../opencode/src/kua/reglages-illisibles.ts")
    for (const [langue, detail, cible, mots] of [
      ["fr", "kua:reglages:vide", "", ["est vide", "dernière version correcte", "supprime-le", "{}", "Recharger"]],
      ["en", "kua:reglages:vide", "", ["is empty", "last correct version", "delete it", "{}", "Reload"]],
      ["fr", "kua:reglages:reference:", "/projet/cles/jeton.txt", ["la référence à cles/jeton.txt est introuvable", "le reste", "Recharger"]],
      ["en", "kua:reglages:reference:", "/projet/cles/jeton.txt", ["the reference to cles/jeton.txt cannot be found", "everything else", "Reload"]],
      ["fr", "kua:reglages:reference:", "", ["une référence {file:…} est introuvable", "le reste", "Recharger"]],
      ["en", "kua:reglages:reference:", "", ["a {file:…} reference cannot be found", "everything else", "Reload"]],
    ] as const) {
      expect(moteur).toContain(JSON.stringify(detail))
      const vu = await ouvrir(langue, [{ path: chez, message: "texte du moteur", detail: detail + cible }])
      for (const dit of ["~/.config/kua/kilo.jsonc", ...mots]) expect(vu.annonces[0]).toContain(dit)
      for (const tu of ["kua:", "{{", "/projet/", "texte du moteur"]) expect(vu.annonces[0]).not.toContain(tu)
      expect(vu.ouverts).toEqual([chez])
    }
  })

  it("une action refusée faute de réglages lisibles se dit en clair, avec le fichier", async () => {
    const { traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const debut = "The settings file "
    const suite = " is damaged and Kua has no correct version of it"
    // La phrase du moteur : si elle change, la traduction ne prend plus, et l'essai le dit.
    const moteur = lire("../opencode/src/kua/reglages-illisibles.ts")
    for (const morceau of [debut, suite]) expect(moteur).toContain(morceau)
    const t = (langue: string) => (cle: string, valeurs?: Record<string, string | number | boolean>) =>
      (texteKua(langue, cle) ?? cle).replace("{{fichier}}", String(valeurs?.fichier))
    const erreur = `${debut}"/maison/un dossier/kilo.jsonc"${suite}: until it is fixed, you can only read.`
    for (const [langue, mot] of [
      ["fr", "Recharger"],
      ["en", "Reload"],
    ] as const) {
      const texte = traduireRefus(erreur, t(langue))
      for (const dit of ["/maison/un dossier/kilo.jsonc", mot]) expect(texte).toContain(dit)
      expect(texte).not.toContain("you can only read.")
    }
  })

  it("« toujours » qui ne s'enregistre pas dans un fichier abîmé : la carte dit pourquoi et quoi choisir", async () => {
    for (const nom of ["ConfigJsonError", "ConfigInvalidError"]) {
      const envois: { type?: string; message?: string }[] = []
      const client = {
        permission: {
          saveAlwaysRules: async () => {
            throw new Error("400", { cause: { body: { name: nom, data: { path: "/a/kilo.jsonc" } }, status: 400 } })
          },
          list: async () => ({ data: [{ id: "une" }] }),
        },
      }
      // as : la réponse à une carte n'appelle que ces fonctions.
      const contexte = {
        client,
        postMessage: (envoi: { type?: string }) => envois.push(envoi),
        getWorkspaceDirectory: () => "/projet",
        getPermissionDirectory: () => "/projet",
        clearPermissionDirectory: () => {},
        phrase: (cle: string) => cle,
      } as unknown as PermissionContext
      await handlePermissionResponse(contexte, "une", "session", "once", ["ls *"], [])
      expect(envois).toEqual([{ type: "permissionError", permissionID: "une", message: "kua.reglages.regle" }])
    }
  })

  it("« Ouvrir le fichier » vise le premier avis qui a un fichier", async () => {
    const liste = [{ path: "/projet", message: "Unknown key" }, casse("/projet/kilo.json")]
    const vu = await ouvrir("fr", liste)
    expect(vu.boutons).toEqual(["Ouvrir le fichier", "Voir les détails"])
    expect(vu.ouverts).toEqual(["/projet/kilo.json"])
  })

  it("pas de bouton pour un chemin qui n'est pas un fichier du disque", async () => {
    const vu = await ouvrir("fr", [casse("KILO_CONFIG_CONTENT")], "aucun")
    expect(vu.boutons).not.toContain("Ouvrir le fichier")
  })

  it("une valeur refusée se dit en clair, dans la langue, sans la valeur", async () => {
    const chemin = "/projet/kilo.json"
    const message = `Configuration is invalid at ${chemin}: instructions Expected array, got "SECRET-DU-FICHIER"`
    for (const [langue, mot] of [
      ["fr", "valeur"],
      ["en", "value"],
    ] as const) {
      const vu = await ouvrir(langue, [{ path: chemin, message }])
      expect(vu.annonces[0]).toContain("kilo.json")
      expect(vu.annonces[0]).toContain(mot)
      expect(vu.annonces[0]).not.toContain("Configuration is invalid")
      expect(vu.annonces[0]! + vu.details).not.toContain("SECRET-DU-FICHIER")
    }
    // Une clé inconnue laisse le fichier appliqué : sa phrase n'est pas changée.
    const inconnue = await ouvrir("fr", [{ path: chemin, message: `Configuration is invalid at ${chemin}: x`, detail: "x" }])
    expect(inconnue.annonces[0]).toContain("Configuration is invalid")
  })

  it("après « Recharger », un fichier toujours cassé est annoncé de nouveau", async () => {
    const annonces: string[] = []
    Object.assign(vscode.workspace, { getConfiguration: () => ({ get: () => undefined }) })
    Object.assign(vscode.window, { showWarningMessage: async (texte: string) => void annonces.push(texte) })
    const client = {
      config: { warnings: async () => ({ data: [casse("/projet/kilo.json")] }) },
      instance: { reload: async () => ({}) },
    }
    const service = { getClient: () => client }
    // as : seuls le client, l'avis et le rechargement servent ici.
    const panneau = new KiloProvider({} as never, service as never, undefined, {
      rootDirectory: () => "/projet",
    }) as unknown as { checkConfigWarnings: (origine: string) => Promise<void>; handleReload: () => Promise<void> }
    await panneau.checkConfigWarnings("essai")
    await panneau.checkConfigWarnings("essai")
    expect(annonces).toHaveLength(1)
    await panneau.handleReload()
    expect(annonces).toHaveLength(2)
  })

  it("abîmé pendant que Kua tourne : l'avis paraît dès que le moteur a relu, une fois par changement, tous panneaux ouverts", async () => {
    const { annonces, moteur, relu } = await enMarche("fr", 2)
    await relu()
    expect(annonces).toEqual([])
    moteur.liste = [abime]
    await relu()
    await relu()
    expect(annonces).toHaveLength(1)
    expect(annonces[0]).toContain("derniers changements ne s'appliquent pas")
    // Réparé, puis abîmé de nouveau.
    moteur.liste = []
    await relu()
    moteur.liste = [abime]
    await relu()
    expect(annonces).toHaveLength(2)
    // Un second fichier s'abîme : la liste change. Dans un autre ordre, c'est la même.
    moteur.liste = [abime, casse("/projet/kilo.json")]
    await relu()
    expect(annonces).toHaveLength(3)
    moteur.liste = moteur.liste.toReversed()
    await relu()
    expect(annonces).toHaveLength(3)
  })

  it("un fichier de réglages enregistré dans l'éditeur : les avis sont demandés tout de suite, pas pour un autre fichier", async () => {
    const { annonces, moteur, enregistre } = await enMarche("fr", 1)
    moteur.liste = [abime]
    await enregistre("/projet/src/kilo.ts")
    expect(annonces).toEqual([])
    await enregistre(abime.path)
    await enregistre(abime.path)
    expect(annonces).toHaveLength(1)
  })

  it("le moteur ne répond pas : rien ne casse, et l'avis paraît à la relecture suivante", async () => {
    const { annonces, moteur, relu } = await enMarche("fr", 1)
    moteur.panne = true
    moteur.liste = [abime]
    await relu()
    expect(annonces).toEqual([])
    moteur.panne = false
    await relu()
    expect(annonces).toHaveLength(1)
  })

  it("« Recharger » : l'avis déjà paru pendant la relecture ne se répète pas ; le même qu'avant se redit", async () => {
    const { annonces, moteur, relu, recharge } = await enMarche("fr", 1)
    moteur.recharger = async () => {
      moteur.liste = [abime]
      await relu()
    }
    await recharge()
    expect(annonces).toHaveLength(1)
    await recharge()
    expect(annonces).toHaveLength(2)
  })

  it("« Recharger » pendant que l'agent travaille : refusé en français ou en anglais, sans redire l'avis ensuite", async () => {
    for (const [langue, mots] of [
      ["fr", ["Impossible de recharger", "en cours"]],
      ["en", ["Cannot reload", "in progress"]],
    ] as const) {
      const { annonces, moteur, relu, recharge } = await enMarche(langue, 1)
      moteur.liste = [abime]
      await relu()
      moteur.recharger = async () => {
        throw new Error("409", { cause: { status: 409 } })
      }
      await recharge()
      await relu()
      expect(annonces).toHaveLength(2)
      for (const mot of mots) expect(annonces[1]).toContain(mot)
      expect(annonces[1]).toContain("Kua")
    }
  })

  it("une clé inconnue dans un fichier du dossier personnel : la phrase du moteur écrit « ~/ »", async () => {
    const chez = path.join(os.homedir(), ".config", "kua", "kilo.jsonc")
    const vu = await ouvrir("fr", [{ path: chez, message: `Configuration is invalid at ${chez}: x`, detail: "x" }], "aucun")
    expect(vu.annonces[0]).toContain("invalid at ~/.config/kua/kilo.jsonc: x")
    expect(vu.annonces[0]).not.toContain(os.homedir())
  })

  it("un programme introuvable se dit en clair ; une autre cause garde son détail après une phrase", () => {
    const absent = 'Executable not found in $PATH: "outil-absent"'
    for (const [langue, mot] of [
      ["fr", "introuvable"],
      ["en", "was not found"],
    ] as const) {
      const dit = erreurServeur(absent, langue)
      expect(dit).toContain(mot)
      expect(dit).toContain("outil-absent")
      expect(dit).not.toContain("$PATH")
    }
    expect(erreurServeur("ENOENT: no such file or directory, posix_spawn '/a/outil'", "fr")).toContain("introuvable")
    expect(erreurServeur("Connection closed", "fr")).toMatch(/^Ce serveur n'a pas pu .+ Connection closed$/)
    expect(erreurServeur("Connection closed", "en")).toMatch(/^This server could not .+ Connection closed$/)
    expect(erreurServeur(undefined, "fr")).toBeUndefined()
  })

  it("les champs d'une nouvelle variable sont nommés dans la langue", () => {
    expect([texteKua("fr", "kua.serveur.cle"), texteKua("fr", "kua.serveur.valeur")]).toEqual(["NOM", "valeur"])
    expect([texteKua("en", "kua.serveur.cle"), texteKua("en", "kua.serveur.valeur")]).toEqual(["NAME", "value"])
    expect(lire("webview-ui/src/components/settings/McpEditView.tsx")).not.toMatch(/placeholder="(KEY|value)"/)
  })

  it("aucun bouton à croix des Réglages ne se lit « close »", () => {
    const dossier = "webview-ui/src/components/settings"
    const sans: string[] = []
    let vus = 0
    for (const nom of fs.readdirSync(path.join(racine, dossier)).filter((un) => un.endsWith(".tsx"))) {
      for (const balise of lire(`${dossier}/${nom}`).split("<IconButton").slice(1)) {
        const dedans = balise.slice(0, balise.indexOf("/>"))
        if (!dedans.includes('icon="close"')) continue
        vus += 1
        if (!dedans.includes("aria-label")) sans.push(nom)
      }
    }
    expect(vus).toBeGreaterThanOrEqual(14)
    expect(sans).toEqual([])
  })

  it("le curseur de la taille du texte prend les couleurs du thème", () => {
    expect(lire("webview-ui/src/styles/settings.css")).toMatch(
      /\.settings-font-size-control\s*\{[^}]*input\s*\{[^}]*accent-color:\s*var\(--vscode-button-background\)/,
    )
  })

  it("en français, les Réglages ne disent ni « config », ni « prompt », ni « token »", () => {
    const cles = Object.keys(francais).filter((cle) => cle.startsWith("settings."))
    expect(cles.length).toBeGreaterThan(400)
    const fautifs = cles.flatMap((cle) => {
      const texte = modeleKua("fr", cle, francais, anglais)?.replace(/\{\{[^}]*\}\}/g, " ") ?? ""
      return /(?<![\p{L}])(prompts?|tokens?|config (locale|globale))(?![\p{L}])/iu.test(texte) ? [`${cle} : ${texte}`] : []
    })
    expect(fautifs).toEqual([])
    expect(modeleKua("fr", "settings.openLocalConfig", francais, anglais)).toBe("Réglages de ce projet")
    expect(modeleKua("fr", "settings.openGlobalConfig", francais, anglais)).toBe("Mes réglages")
    expect(modeleKua("fr", "settings.agentBehaviour.mcpEmpty", francais, anglais)).toContain("Mes réglages")
    expect(modeleKua("en", "settings.openLocalConfig", anglais, anglais)).toBe(anglais["settings.openLocalConfig"])
  })
})
