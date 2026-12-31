// kua_change: essais de Kua. Aucun nom technique ni texte anglais dans le fil de l'agent : chaque outil du moteur sans
// dessin à lui a une phrase. Coutures : les sources du moteur et de l'interface, la table, et `nomOutil`.
import { describe, expect, it } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { modeleKua } from "../../../webview-ui/src/kua/textes"
import { cleTerminal, NOMS_OUTILS } from "../../../webview-ui/src/kua/noms-gestes"
import { nomGeste, nomOutil } from "../../../../kilo-ui/src/kua/noms-outils"

const paquets = path.resolve(import.meta.dir, "../../../..")
const source = (chemin: string) => fs.readFileSync(path.join(paquets, chemin), "utf8")
const sources = (dossier: string) =>
  fs
    .readdirSync(path.join(paquets, dossier), { recursive: true, encoding: "utf8" })
    .filter((nom) => /\.tsx?$/.test(nom))
    .map((nom) => source(path.join(dossier, nom)))

/** Le nom donné à `Tool.define` : écrit sur place, ou par une constante du fichier (la commande : tool/shell/id.ts). */
function nomsDuMoteur() {
  const commande = source("opencode/src/tool/shell/id.ts")
  return sources("opencode/src").flatMap((texte) =>
    [...texte.matchAll(/\bTool\.define(?:<[\s\S]*?>)?\(\s*(?:"([^"]+)"|([A-Za-z_.]+))/g)].map(([, nom, variable]) => {
      if (nom) return nom
      const court = variable!.split(".").at(-1)!
      const valeur = new RegExp(`\\bconst ${court} = "([^"]+)"`)
      const lu = valeur.exec(texte)?.[1] ?? (variable === "ShellID.ToolID" ? valeur.exec(commande)?.[1] : undefined)
      if (!lu) throw new Error(`nom d'outil illisible : ${variable}`)
      return lu
    }),
  )
}

function dessines() {
  return new Set(
    [...sources("kilo-ui/src/components"), ...sources("kilo-vscode/webview-ui/src/components")].flatMap((texte) =>
      [...texte.matchAll(/ToolRegistry\.register\(\{\s*name: "([^"]+)"/g)].map((trouve) => trouve[1]!),
    ),
  )
}

const t = (langue: "fr" | "en") => (cle: string) => modeleKua(langue, cle, {}, {}) ?? cle

describe("kua noms des gestes : la table suit le moteur", () => {
  it("lit les noms du moteur, constantes comprises", () => {
    const noms = nomsDuMoteur()
    for (const nom of ["bash", "task", "execute", "cron_create", "board_read"]) expect(noms).toContain(nom)
  })

  it("donne une phrase à chaque outil sans dessin, et à aucun autre", () => {
    const vus = dessines()
    const sans = [...new Set(nomsDuMoteur())].filter((nom) => !vus.has(nom))
    expect(Object.keys(NOMS_OUTILS).sort()).toEqual(sans.sort())
  })

  it("n'écrit ni nom de code ni « session » en français", () => {
    for (const [nom, [fr, en]] of Object.entries(NOMS_OUTILS)) {
      expect(t("fr")(`kua.outil.${nom}`)).toBe(fr)
      expect(t("en")(`kua.outil.${nom}`)).toBe(en)
      expect(`${fr} ${en}`).not.toContain("_")
      expect(fr).not.toMatch(/session/i)
    }
  })
})

describe("kua noms des gestes : à l'écran", () => {
  it("dit la phrase dans la langue de l'utilisateur", () => {
    expect(nomOutil("cron_create", t("fr"))).toBe("Programmer une tâche répétée")
    expect(nomOutil("cron_list", t("fr"))).toBe("Voir les tâches programmées")
    expect(nomOutil("schedule_wakeup", t("en"))).toBe("Wake up later")
  })

  it("nomme chaque geste du navigateur, dans les deux langues, avec l'élément ou la touche", () => {
    const gestes = {
      read: ["Lire la page", "Read the page"],
      click: ["Cliquer", "Click"],
      fill: ["Remplir un champ", "Fill a field"],
      select: ["Choisir dans une liste", "Choose from a list"],
      press: ["Appuyer sur une touche", "Press a key"],
    }
    for (const [action, [fr, en]] of Object.entries(gestes)) {
      expect(nomGeste("browser_act", { action }, {}, t("fr"))?.title).toBe(fr!)
      expect(nomGeste("browser_act", { action }, {}, t("en"))?.title).toBe(en!)
    }
    const clic = nomGeste("browser_act", { action: "click", ref: "e2" }, { element: "Saluer" }, t("fr"))
    expect(clic).toEqual({ title: "Cliquer", subtitle: "Saluer", args: [] })
    expect(nomGeste("browser_act", { action: "press", text: "Enter" }, {}, t("fr"))?.subtitle).toBe("Enter")
  })

  it("ne montre ni repère ni texte écrit ; une action inconnue garde la phrase générale", () => {
    const input = { action: "fill", ref: "e2", text: "confidentiel" }
    expect(JSON.stringify(nomGeste("browser_act", input, {}, t("fr")))).not.toMatch(/confidentiel|e2|action=/)
    const touche = nomGeste("browser_act", { action: "press", text: "confidentiel" }, {}, t("fr"))
    expect(touche?.subtitle).toBeUndefined()
    for (const action of ["drag", "constructor", undefined])
      expect(nomGeste("browser_act", { action }, {}, t("fr"))?.title).toBe("Page du navigateur intégré")
    expect(nomGeste("bash", { action: "click" }, {}, t("fr"))).toBeUndefined()
    // Un nom de page ne retourne pas la ligne et ne cache rien.
    const piege = nomGeste("browser_act", { action: "click" }, { element: "\u202eEnvoyer\u200b\nmaintenant" }, t("fr"))
    expect(piege?.subtitle).toBe("Envoyer maintenant")
    expect(nomGeste("browser_act", { action: "click" }, { element: "\u3164\u2800" }, t("fr"))?.subtitle).toBeUndefined()
  })

  it("garde le nom d'un outil inconnu ou venu d'un MCP", () => {
    for (const nom of ["meteo_chercher", "constructor", ""]) expect(nomOutil(nom, t("fr"))).toBe(nom)
  })

  it("passe par un seul point d'appel", () => {
    const vue = source("kilo-ui/src/components/message-part.tsx")
    expect(vue.match(/nomOutil\(/g)).toHaveLength(1)
    expect(vue).toContain("title: getToolInfo(props.tool).title")
  })
})

describe("kua noms des gestes : textes restés en anglais", () => {
  it("nomme les gestes de lecture et de recherche", () => {
    const vue = source("kilo-ui/src/components/context-tool-results.tsx")
    expect(vue).not.toMatch(/action: "(Read|Search|Find|List)"/)
    expect(["read", "grep", "glob", "list"].map((nom) => t("fr")(`kua.contexte.${nom}`))).toEqual([
      "Lire",
      "Chercher",
      "Trouver",
      "Lister",
    ])
  })

  it("remplace les textes écrits en dur", () => {
    const composants = "kilo-vscode/webview-ui/src/components/chat"
    expect(source(`${composants}/SessionMentionPicker.tsx`)).not.toContain("Search sessions")
    expect(source(`${composants}/PromptInput.tsx`)).not.toContain("Terminal context unavailable")
    expect(source(`${composants}/PromptInput.tsx`)).not.toContain("No files or folders found")
    expect(source(`${composants}/TaskTimeline.tsx`)).not.toContain("Session activity timeline")
    expect(t("fr")("kua.mentions.chercherConversation")).toBe("Chercher une conversation")
    expect(t("fr")("kua.mentions.aucunFichier")).toBe("Aucun fichier ni dossier trouvé")
  })

  it("dit les pannes connues du terminal, et garde les autres telles quelles", () => {
    expect(t("fr")(cleTerminal("No terminal content available"))).toBe("Le terminal n'a rien à montrer.")
    expect(t("fr")(cleTerminal("Timed out while reading terminal output"))).toBe(
      "La lecture du terminal a pris trop de temps.",
    )
    expect(cleTerminal("ENOENT")).toBe("kua.terminal.autre")
    expect(t("fr")("kua.terminal.autre")).toBe("kua.terminal.autre")
  })

  it("ne montre plus « Grep » ni « Glob »", () => {
    expect(t("fr")("ui.tool.grep")).toBe("Rechercher")
    expect(t("en")("ui.tool.grep")).toBe("Search")
    expect(t("fr")("ui.tool.glob")).toBe("Trouver des fichiers")
    expect(t("en")("ui.tool.glob")).toBe("Find files")
  })
})
