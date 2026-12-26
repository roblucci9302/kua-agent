// kua_change: essais de Kua (« les mots de la fenêtre ») : en français, Kua dit « copie de travail » et
// « conversation » ; la fenêtre à plusieurs agents s'appelle « Agents ». Les textes lus sont ceux que l'utilisateur
// voit, après les remplacements de Kua : un texte que Kilo ajoutera rend cet essai rouge.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { nomsKua } from "../../../src/kua/marque"
import { executeVscodeTask } from "../../../src/agent-manager/task-runner"
import { SETUP_SCRIPT_TEMPLATE, SETUP_SCRIPT_TEMPLATE_POWERSHELL } from "../../../src/agent-manager/setup-script-template"
import { translate } from "../../../src/services/i18n"
import { dict as hoteEn } from "../../../src/services/i18n/en"
import { dict as hoteFr } from "../../../src/services/i18n/fr"
import { dict as serveurEn } from "../../../src/services/cli-backend/i18n/en"
import { dict as serveurFr } from "../../../src/services/cli-backend/i18n/fr"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as gestionnaireEn } from "../../../webview-ui/agent-manager/i18n/en"
import dictionnaireFr from "../../../webview-ui/src/context/language-dictionaries/fr"
import { CLES_KILO_GARDEES, modeleKua } from "../../../webview-ui/src/kua/textes"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"

const racine = path.resolve(import.meta.dir, "../../..")
const lire = (fichier: string) => fs.readFileSync(path.join(racine, fichier), "utf8")
/** Les clés écrites dans un dictionnaire de Kua : celles que Kilo n'a pas (« kua.* ») sont lues aussi. */
const clesDe = (fichier: string) =>
  [...lire(fichier).matchAll(/"([A-Za-z][\w:-]*(?:\.[\w:-]+)+)":/g)].map((trouve) => trouve[1]!)

// Comme context/language.tsx : la même base anglaise, puis le dictionnaire français.
const base = { ...appEn, ...uiEn, ...kiloEn }
const anglais: Record<string, string> = { ...base, ...gestionnaireEn }
const francais = dictionnaireFr(base)

type Textes = Array<readonly [string, string]>
const panneau = (langue: "fr" | "en"): Textes => {
  const dictionnaire = langue === "fr" ? francais : anglais
  const cles = new Set([...Object.keys(dictionnaire), ...clesDe("webview-ui/src/kua/textes.ts")])
  const gardees = new Set<string>(CLES_KILO_GARDEES)
  return [...cles].flatMap((cle) => {
    const texte = gardees.has(cle) ? undefined : modeleKua(langue, cle, dictionnaire, anglais)
    return texte === undefined ? [] : [[cle, texte] as const]
  })
}
const extension = (langue: "fr" | "en"): Textes => [
  ...[...new Set([...Object.keys(hoteEn), ...Object.keys(hoteFr), ...clesDe("src/kua/textes-hote.ts")])].map(
    (cle) => [cle, translate(langue, cle)] as const,
  ),
  ...Object.entries(langue === "fr" ? { ...serveurEn, ...serveurFr } : serveurEn).map(
    ([cle, texte]) => [cle, nomsKua(texte)] as const,
  ),
]

// Un paramètre {{…}}, une adresse ou le dossier des copies sur le disque ne sont pas des mots.
const HORS_MOTS = /\{\{[^}]*\}\}|https?:\/\/\S+|\.kilo\/worktrees/g
const MOTS = /(?<![\p{L}\p{N}_])(?:worktrees?|sessions?|arbres? de travail)(?![\p{L}\p{N}_])/iu
// Les seuls textes où « session » ne désigne pas une conversation.
const PERMIS: Record<string, string> = {
  "kua.connexion.raison.fermee": "la session de connexion au compte, pas une conversation",
  "provider.connect.bedrock.sessionToken.label": "le « session token » d'AWS, un jeton de connexion",
  "provider.connect.bedrock.sessionToken.placeholder": "le « session token » d'AWS, un jeton de connexion",
}
const fautifs = (textes: Textes, motif: RegExp) =>
  textes
    .filter(([cle, texte]) => !(cle in PERMIS) && motif.test(texte.replace(HORS_MOTS, " ")))
    .map(([cle, texte]) => `${cle} : ${texte}`)

describe("kua vocabulaire", () => {
  it("le motif voit « worktree » et « session », pas les noms de fichiers ni d'outils", () => {
    const voit = (texte: string) => fautifs([["cle", texte]], MOTS).length === 1
    for (const texte of ["Nouveau Worktree", "des worktrees", "LOCAL ET WORKTREES", "Arbre de travail", "la session", "2 Sessions", "l'ID de session"])
      expect(voit(texte), texte).toBe(true)
    for (const texte of ["dans .kilo/worktrees", "{{session}}", "browser_open", "session_id", "possession"])
      expect(voit(texte), texte).toBe(false)
  })

  it("aucun texte français du panneau ne dit « worktree » ni « session »", () => {
    const textes = panneau("fr")
    expect(textes.length).toBeGreaterThan(1500)
    expect(fautifs(textes, MOTS)).toEqual([])
  })

  it("aucun texte français de l'extension ne dit « worktree » ni « session »", () => {
    expect(fautifs(extension("fr"), MOTS)).toEqual([])
  })

  it("une réécriture de Kilo ne remplace jamais un texte écrit par Kua", () => {
    const siens = new Set(clesDe("webview-ui/src/kua/textes.ts"))
    expect(clesDe("webview-ui/src/kua/vocabulaire.ts").filter((cle) => siens.has(cle))).toEqual([])
  })

  it("la carte qui ouvre le dossier .git dit que la commande reste sous protection", () => {
    const carte = "notification.permission.descriptionSandboxEscalation"
    expect(new Map(panneau("fr")).get(carte)).toStartWith("La commande reste sous protection.")
    expect(new Map(panneau("en")).get(carte)).toStartWith("The command stays protected.")
  })

  it("les deux boutons sous la liste des projets tiennent dans leur colonne", () => {
    // 120 px chacun à la largeur d'ouverture, icône comprise : au-delà de dix signes, le libellé est coupé.
    const textes = new Map(panneau("fr"))
    for (const cle of ["agentManager.project.new", "agentManager.project.add"])
      expect(textes.get(cle)?.length, `${cle} : ${textes.get(cle)}`).toBeLessThanOrEqual(10)
  })

  it("le texte se lit pendant que la police charge", () => {
    const polices = lire("../kilo-ui/src/styles/kua/kua-polices.css")
    expect(polices.match(/font-display: \w+/g)).toEqual(["font-display: swap", "font-display: swap"])
  })

  it("chaque exception sert encore", () => {
    const textes = new Map(panneau("fr"))
    expect(Object.keys(PERMIS).filter((cle) => !MOTS.test(textes.get(cle) ?? ""))).toEqual([])
  })

  it("aucun texte affiché, français ou anglais, ne dit « Agent Manager »", () => {
    const textes = [...panneau("fr"), ...panneau("en"), ...extension("fr"), ...extension("en")]
    expect(textes.filter(([, texte]) => /agent manager/i.test(texte)).map(([cle, texte]) => `${cle} : ${texte}`)).toEqual([])
    expect(new Map(panneau("fr")).get("agentManager.settings.title")).toBe("Agents")
    expect(new Map(panneau("en")).get("sidebar.topBar.agentManager")).toBe("Agents")
  })

  it("l'onglet, les dialogues et le canal de sortie ne disent pas « Agent Manager »", () => {
    const fichiers = ["vscode-host.ts", "AgentManagerProvider.ts", "worktree-doctor.ts", "worktree-diagnostics.ts"]
    // Les messages de journal et de télémétrie gardent le nom de Kilo : seuls ceux-ci sont affichés.
    const affiches = /(?:Kua Agent Manager|"Agent Manager"|to Agent Manager|the Agent Manager browser)/g
    const trouves = fichiers.flatMap((nom) =>
      (lire(`src/agent-manager/${nom}`).match(affiches) ?? []).map((texte) => `${nom} :: ${texte}`),
    )
    expect(trouves).toEqual([])
  })

  it("manifeste livré : les commandes et les réglages disent « Agents »", () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-mots-"))
    const copie = path.join(dossier, "package.json")
    fs.copyFileSync(path.join(racine, "package.json"), copie)
    const joue = Bun.spawnSync([process.execPath, path.resolve(racine, "../../kua/filtrer-manifeste.ts"), copie])
    const livre = fs.readFileSync(copie, "utf8")
    fs.rmSync(dossier, { recursive: true, force: true })
    expect(joue.exitCode, joue.stderr.toString()).toBe(0)
    expect(livre.match(/[^"]*agent manager[^"]*/gi) ?? []).toEqual([])
    expect(livre).toContain('"Agents: New Worktree"')
  }, 30_000)

  it("« pull request » s'écrit en entier dans les phrases", () => {
    expect(fautifs(panneau("fr"), /badges (?:de )?PR|(?:du|la|de|une) PR(?![\p{L}])|PR (?:Summary|comment)/u)).toEqual([])
  })

  it("la tâche du script se nomme « Préparation (…) » ou « Setup (…) »", async () => {
    expect(translate("fr", "kua.script.tache", { dossier: "lion" })).toBe("Préparation (lion)")
    expect(translate("en", "kua.script.tache", { dossier: "lion" })).toBe("Setup (lion)")

    // Le décor partagé a des tâches vides (tests/setup/vscode-mock.ts) : les fonctions sont posées le temps d'un lancement.
    const taches: Record<string, unknown> = require("vscode").tasks
    const noms: string[] = []
    let finir = (_evenement: { execution: unknown; exitCode: number }) => {}
    const execution = {}
    // La langue aussi : un essai voisin peut laisser son propre réglage dans le décor partagé.
    const espace: Record<string, unknown> = require("vscode").workspace
    const reglages = espace.getConfiguration
    espace.getConfiguration = () => ({ get: () => "en" })
    Object.assign(taches, {
      executeTask: async (tache: { name: string }) => {
        noms.push(tache.name)
        setTimeout(() => finir({ execution, exitCode: 0 }), 0)
        return execution
      },
      onDidEndTaskProcess: (suite: typeof finir) => {
        finir = suite
        return { dispose: () => {} }
      },
      onDidEndTask: () => ({ dispose: () => {} }),
    })
    try {
      expect(await executeVscodeTask({ command: "sh", args: [], cwd: "/depot/.kilo/worktrees/lion", env: {} })).toBe(0)
    } finally {
      espace.getConfiguration = reglages
      for (const cle of Object.keys(taches)) delete taches[cle]
    }
    expect(noms).toEqual(["Setup (lion)"])
  })

  it("le fichier de script que l'utilisateur ouvre ne nomme pas Kilo", () => {
    for (const modele of [SETUP_SCRIPT_TEMPLATE, SETUP_SCRIPT_TEMPLATE_POWERSHELL])
      expect(modele.match(/.*kilo.*/gi) ?? []).toEqual([])
  })

  it("chaque clé réécrite par Kua existe encore chez Kilo", async () => {
    const { VOCABULAIRE } = await import("../../../webview-ui/src/kua/vocabulaire")
    expect(Object.keys(VOCABULAIRE).filter((cle) => !(cle in francais))).toEqual([])
  })
})
