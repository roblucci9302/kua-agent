// kua_change: essais de Kua (« les finitions du panneau ») : les restes vus à l'écran. Ni « sandbox » ni « bac à sable »
// (Kua dit « la protection »), menu « / » dans la langue de Kua, export et copies d'une conversation nommés par Kua.
// Les modules de Kua sont importés dans chaque essai : un manque rougit l'essai qui le concerne, pas le fichier entier.
import { afterEach, describe, expect, it, mock } from "bun:test"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { createRoot } from "solid-js"
import * as vscode from "vscode"
import type { Session } from "@kilocode/sdk/v2/client"
import { nomsKua } from "../../../src/kua/marque"
import { formatTranscript } from "../../../src/kilo-provider/export-transcript"
import { handleForkSession } from "../../../src/kilo-provider/fork-session"
import { translate } from "../../../src/services/i18n"
import { dict as hoteEn } from "../../../src/services/i18n/en"
import { dict as hoteFr } from "../../../src/services/i18n/fr"
import { dict as serveurEn } from "../../../src/services/cli-backend/i18n/en"
import { dict as serveurFr } from "../../../src/services/cli-backend/i18n/fr"
import { dict as appEn } from "../../../webview-ui/src/i18n/en"
import { dict as gestionnaireEn } from "../../../webview-ui/agent-manager/i18n/en"
import dictionnaireFr from "../../../webview-ui/src/context/language-dictionaries/fr"
import { useSlashCommand } from "../../../webview-ui/src/hooks/useSlashCommand"
import { CLES_KILO_GARDEES, modeleKua, texteKua } from "../../../webview-ui/src/kua/textes"
import type { ExtensionMessage, SlashCommandInfo } from "../../../webview-ui/src/types/messages"
import { dict as uiEn } from "@kilocode/kilo-ui/i18n/en"
import { dict as kiloEn } from "../../../../kilo-i18n/src/en"

const racine = path.resolve(import.meta.dir, "../../..")
const depot = path.resolve(racine, "../..")
const lire = (fichier: string) => fs.readFileSync(path.join(depot, fichier), "utf8")
const clesDe = (fichier: string) =>
  [...fs.readFileSync(path.join(racine, fichier), "utf8").matchAll(/"([A-Za-z][\w:-]*(?:\.[\w:-]+)+)":/g)].map(
    (trouve) => trouve[1]!,
  )

// Comme context/language.tsx : la base anglaise, puis le dictionnaire de la langue.
const base = { ...appEn, ...uiEn, ...kiloEn }
const anglais: Record<string, string> = { ...base, ...gestionnaireEn }
const francais = dictionnaireFr(base)

/** Tous les textes affichés dans une langue : panneau et extension, dictionnaires de Kilo compris. */
function affiches(langue: "fr" | "en") {
  const dictionnaire = langue === "fr" ? francais : anglais
  const panneau = [...new Set([...Object.keys(dictionnaire), ...clesDe("webview-ui/src/kua/textes.ts")])].flatMap(
    (cle) => {
      const texte = modeleKua(langue, cle, dictionnaire, anglais)
      return texte === undefined ? [] : [[cle, texte] as const]
    },
  )
  const hote = [...new Set([...Object.keys(hoteEn), ...Object.keys(hoteFr), ...clesDe("src/kua/textes-hote.ts")])].map(
    (cle) => [cle, translate(langue, cle)] as const,
  )
  const serveur = Object.entries(langue === "fr" ? { ...serveurEn, ...serveurFr } : serveurEn).map(
    ([cle, texte]) => [cle, nomsKua(texte)] as const,
  )
  return [...panneau, ...hote, ...serveur]
}
// Les paramètres {{…}} ne sont pas des mots.
const disant = (langue: "fr" | "en", motif: RegExp) =>
  affiches(langue)
    .filter(([cle]) => !(CLES_KILO_GARDEES as readonly string[]).includes(cle))
    .filter(([, texte]) => motif.test(texte.replace(/\{\{[^}]*\}\}/g, " ")))
    .map(([cle, texte]) => `${cle} : ${texte}`)

/** Le menu « / » : le vrai crochet, avec les commandes que le moteur envoie. */
function menu(langue: string | undefined, serveur: SlashCommandInfo[] = [], extra: SlashCommandInfo[] = []) {
  const recevoir = new Set<(message: ExtensionMessage) => void>()
  return createRoot((fin) => {
    const slash = useSlashCommand(
      {
        postMessage: () => {},
        onMessage: (suite) => {
          recevoir.add(suite)
          return () => recevoir.delete(suite)
        },
      },
      { action: () => {}, enabled: () => true },
      undefined,
      undefined,
      undefined,
      extra,
      langue === undefined ? undefined : () => langue,
    )
    for (const suite of recevoir) suite({ type: "commandsLoaded", commands: serveur } as ExtensionMessage)
    const liste = slash.commands()
    slash.onInput("/protection", "/protection".length)
    const trouvees = slash.results().map((c) => c.name)
    fin()
    return { liste, trouvees }
  })
}

// Les descriptions anglaises que le moteur écrit lui-même, lues dans ses sources : une reprise de Kilo qui en change
// une rend l'essai rouge.
const DU_MOTEUR = [
  ["init", "guided AGENTS.md setup", "packages/opencode/src/command/index.ts"],
  ["review", "review changes [uncommitted|staged|unpushed|branch|commit|pr]", "packages/opencode/src/kilocode/review/command.ts"],
  ["resume-claude", "import a Claude Code session transcript", "packages/opencode/src/kilocode/session-resume/index.ts"],
  ["resume-codex", "import an OpenAI Codex session transcript", "packages/opencode/src/kilocode/session-resume/index.ts"],
] as const

const guide = () => /name: "kilo-config",\s*description:\s*"([^"]+)"/.exec(lire("packages/opencode/src/kilocode/skills/builtin.ts"))![1]!

const poses: (() => void)[] = []
function poser(objet: object, cle: string, valeur: unknown) {
  const avant = Object.getOwnPropertyDescriptor(objet, cle)
  Object.defineProperty(objet, cle, { configurable: true, writable: true, value: valeur })
  poses.push(() => {
    if (avant) Object.defineProperty(objet, cle, avant)
    else Reflect.deleteProperty(objet, cle)
  })
}
const enLangue = (langue: string) =>
  poser(vscode.workspace, "getConfiguration", () => ({
    get: (cle: string, repli?: unknown) => (cle === "language" ? langue : repli),
    inspect: () => undefined,
    update: async () => {},
  }))
afterEach(() => {
  for (const remettre of poses.splice(0).reverse()) remettre()
})

/** La barre latérale duplique `titre`, parmi les conversations `titres` ; rend le titre de la copie. */
async function dupliquer(titre: string, titres: string[]) {
  const copie = { id: `copie-${titres.length}`, title: `${titre} (fork #1)` } as Session
  const client = {
    session: {
      fork: mock(async () => ({ data: copie })),
      list: mock(async () => ({ data: titres.map((title, i) => ({ id: `s${i}`, title })) })),
      update: mock(async (entree: { title: string }) => ({ data: { ...copie, title: entree.title } })),
    },
  }
  let nom = ""
  await handleForkSession(
    {
      connection: { getClient: () => client } as never,
      post: () => undefined,
      register: () => undefined,
      forked: (session) => (nom = session.title),
      status: () => "idle",
      directory: () => "/projet",
    },
    "source",
  )
  titres.push(nom)
  return nom
}

describe("kua finitions", () => {
  it("aucun texte français affiché ne dit « sandbox » ni « bac à sable »", () => {
    expect(disant("fr", /sandbox|bac à sable|\b(du|le|au) bac\b/i)).toEqual([])
  })

  it("aucun texte anglais affiché ne dit « sandbox »", () => {
    expect(disant("en", /sandbox/i)).toEqual([])
  })

  it("le bouton de protection dit « Désactiver la protection »", () => {
    expect(modeleKua("fr", "prompt.action.sandbox.disable", francais, anglais)).toBe("Désactiver la protection")
    expect(modeleKua("fr", "prompt.action.sandbox.enable", francais, anglais)).toBe("Activer la protection")
    expect(modeleKua("en", "prompt.action.sandbox.disable", anglais, anglais)).toBe("Turn protection off")
  })

  it("le manifeste livré ne dit pas « sandbox » dans un texte affiché", async () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-manifeste-"))
    const copie = path.join(dossier, "package.json")
    fs.copyFileSync(path.join(racine, "package.json"), copie)
    const joue = Bun.spawnSync(["bun", path.join(depot, "kua/filtrer-manifeste.ts"), copie])
    expect(joue.exitCode, joue.stderr.toString()).toBe(0)
    const fautifs: string[] = []
    const voir = (noeud: unknown, cle: string) => {
      if (typeof noeud === "object" && noeud !== null)
        for (const [nom, fils] of Object.entries(noeud)) voir(fils, nom)
      else if (typeof noeud === "string" && /description|title/i.test(cle) && /sandbox/i.test(noeud)) fautifs.push(noeud)
    }
    voir(JSON.parse(fs.readFileSync(copie, "utf8")).contributes, "")
    fs.rmSync(dossier, { recursive: true, force: true })
    expect(fautifs).toEqual([])
  }, 30_000)

  it("menu « / » : chaque commande intégrée est décrite en français", () => {
    const moteur = DU_MOTEUR.map(([name, description]) => ({ name, description, source: "command" as const, hints: [] }))
    const maj = { name: "update-from-base", description: "Ask the worktree agent to fetch and merge its saved base branch", hints: [] }
    const avant = new Map(menu(undefined, moteur, [maj]).liste.map((c) => [c.name, c.description]))
    const apres = menu("fr", moteur, [maj]).liste
    expect(apres.length).toBeGreaterThan(30)
    expect(apres.filter((c) => c.description === avant.get(c.name)).map((c) => c.name)).toEqual([])
    expect(apres.find((c) => c.name === "new")?.description).toBe("Commencer une nouvelle conversation")
  })

  it("menu « / » : les descriptions du moteur sont bien celles qu'il écrit", () => {
    for (const [, description, fichier] of DU_MOTEUR) expect(lire(fichier)).toContain(`"${description}"`)
  })

  it("menu « / » : une commande écrite par l'utilisateur ou un projet reste telle quelle", () => {
    const miennes = [
      { name: "init", description: "Initialise mon projet", source: "command" as const, hints: [] },
      { name: "banc", description: "Start a new session", source: "command" as const, hints: [] },
      { name: "outil", description: "review changes [uncommitted|staged|unpushed|branch|commit|pr]", source: "mcp" as const, hints: [] },
    ]
    const vues = menu("fr", miennes).liste
    for (const mienne of miennes) expect(vues.find((c) => c.name === mienne.name)?.description).toBe(mienne.description)
  })

  it("menu « / » : la description de /goal suit la langue, chargée après l'ouverture du panneau", () => {
    const composeur = lire("packages/kilo-vscode/webview-ui/src/components/chat/PromptInput.tsx")
    expect(composeur).toContain('get description() { return language.t("prompt.goal.set") }')
  })

  it("menu « / » : taper « protection » trouve la commande", () => {
    expect(menu("fr").trouvees).toContain("sandbox")
    expect(menu("en").trouvees).toContain("sandbox")
  })

  it("menu « / » : le guide intégré au moteur n'est pas proposé ; une compétence du même nom, si", () => {
    const integre = { name: "kilo-config", description: guide(), source: "skill" as const, hints: [] }
    expect(menu("fr", [integre]).liste.map((c) => c.name)).not.toContain("kilo-config")
    const mienne = { ...integre, description: "Ma compétence" }
    expect(menu("fr", [mienne]).liste.map((c) => c.name)).toContain("kilo-config")
  })

  it("la liste des compétences des Réglages ne montre pas le guide intégré", () => {
    const page = lire("packages/kilo-vscode/webview-ui/src/components/settings/AgentBehaviourTab.tsx")
    expect(page).toContain("session.skills().filter((skill) => !builtin(skill))")
  })

  it("menu « / » : titres des groupes et menu vide dans la langue de Kua", () => {
    const cles = ["actions", "liste", "competences", "aucune"].map((c) => `kua.commandes.${c}`)
    expect(cles.map((c) => texteKua("fr", c))).toEqual(["Actions", "Commandes", "Compétences", "Aucune commande trouvée"])
    expect(cles.map((c) => texteKua("en", c))).toEqual(["Actions", "Commands", "Skills", "No commands found"])
    const composeur = lire("packages/kilo-vscode/webview-ui/src/components/chat/PromptInput.tsx")
    for (const cle of cles) expect(composeur).toContain(cle)
    expect(composeur).not.toContain(">No commands found<")
  })

  it("l'en-tête d'un message envoyé par une commande dit « Envoyé par »", async () => {
    const { libelleInjecte } = await import("../../../webview-ui/src/kua/commandes")
    expect(libelleInjecte("fr", "Sent by Kua · /review branch")).toBe("Envoyé par Kua · /review branch")
    expect(libelleInjecte("fr", "Sent by Kua · Fix pull request feedback")).toBe(
      "Envoyé par Kua · Corriger les retours sur la pull request",
    )
    expect(libelleInjecte("fr", "Scheduled wakeup")).toBe("Réveil programmé")
    expect(libelleInjecte("en", "Sent by Kua · /init")).toBe("Sent by Kua · /init")
    const bulle = lire("packages/kilo-vscode/webview-ui/src/components/chat/VscodeUserMessage.tsx")
    expect(bulle).toContain("libelleInjecte(language.locale(), injected.label)")
  })

  it("l'export : avis « Conversation exportée. » et titres du fichier en français, même format", () => {
    expect(translate("fr", "kua.export.fait")).toBe("Conversation exportée.")
    expect(translate("en", "kua.export.fait")).toBe("Conversation exported.")
    expect(lire("packages/kilo-vscode/src/KiloProvider.ts")).not.toContain("exported as Markdown.")
    const session = { id: "ses_1", title: "Essai", time: { created: 1000, updated: 2000 } } as Session
    const texte = formatTranscript(
      session,
      [
        { info: { role: "user" }, parts: [{ type: "text", text: "Bonjour" }] },
        { info: { role: "assistant" }, parts: [{ type: "tool", tool: "read" }] },
      ] as never,
      (cle) => translate("fr", cle),
    )
    for (const attendu of [
      "# Essai\n\n**Identifiant de la conversation :** ses_1\n**Créée le :** ",
      "\n**Modifiée le :** ",
      "## Utilisateur\n\nBonjour",
      "## Assistant\n\n**Outil : read**",
    ])
      expect(texte).toContain(attendu)
  })

  it("les deux gestes de copie : « Dupliquer jusqu'ici » et « Dupliquer la conversation »", () => {
    expect(modeleKua("fr", "ui.message.forkMessage", francais, anglais)).toBe("Dupliquer jusqu'ici")
    expect(modeleKua("fr", "agentManager.tab.forkSession", francais, anglais)).toBe("Dupliquer la conversation")
    expect(modeleKua("en", "ui.message.forkMessage", anglais, anglais)).toBe("Duplicate up to here")
    expect(modeleKua("en", "agentManager.tab.forkSession", anglais, anglais)).toBe("Duplicate conversation")
  })

  it("deux copies d'une conversation ne portent pas le même nom", async () => {
    enLangue("fr")
    const titres = ["Essai"]
    expect(await dupliquer("Essai", titres)).toBe("Essai (copie)")
    expect(await dupliquer("Essai", titres)).toBe("Essai (copie 2)")
    expect(await dupliquer("Essai (copie)", titres)).toBe("Essai (copie 3)")
  })

  it("la copie d'une conversation sans titre porte le titre affiché, en anglais aussi", async () => {
    enLangue("en")
    expect(await dupliquer("New session - 2026-01-02T03:04:05.000Z", [])).toBe("New session (copy)")
  })

  it("avec une seule conversation, la copie entière reste proposée sous le fil", () => {
    const vue = lire("packages/kilo-vscode/webview-ui/src/components/chat/ChatView.tsx")
    expect(vue).toContain("(!isSidebar() || !showTabStrip(tabs?.ids() ?? []))")
    // Sans ce branchement, la barre latérale n'a aucun moyen de la demander : le bouton ne s'affiche pas.
    const app = lire("packages/kilo-vscode/webview-ui/src/App.tsx")
    expect(app.match(/onForkSession=\{handleForkMessage\}/g)?.length).toBe(2)
  })
})
