// kua_change: fichier propre à Kua (« Réglages propres »).
// Les vraies pages des Réglages sous happy-dom, avec les textes français que l'utilisateur lit (comme
// context/language.tsx) : ce qu'elles montrent et ce qu'elles ne montrent plus. Un cas par lancement (premier argument).
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { Config, WebviewMessage } from "../../../webview-ui/src/types/messages"
import { deepMerge } from "../../../webview-ui/src/utils/config-utils"

const window = new Window({ url: "http://localhost" })
Object.defineProperty(window, "origin", { value: window.location.origin })
Object.defineProperty(window.document, "hasFocus", { value: () => true })
const sent: WebviewMessage[] = []
const api = {
  postMessage: (message: WebviewMessage) => {
    sent.push(message)
  },
  getState: () => undefined,
  setState: () => {},
}

Object.assign(globalThis, {
  window,
  document: window.document,
  navigator: window.navigator,
  localStorage: window.localStorage,
  Node: window.Node,
  NodeFilter: window.NodeFilter,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLHeadElement: window.HTMLHeadElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  HTMLButtonElement: window.HTMLButtonElement,
  SVGElement: window.SVGElement,
  MutationObserver: window.MutationObserver,
  IntersectionObserver: window.IntersectionObserver,
  ResizeObserver: window.ResizeObserver,
  CustomEvent: window.CustomEvent,
  customElements: window.customElements,
  Event: window.Event,
  MouseEvent: window.MouseEvent,
  MessageEvent: window.MessageEvent,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  getComputedStyle: window.getComputedStyle.bind(window),
  acquireVsCodeApi: () => api,
})

// Les modules de la vue lisent `window` à l'import : ils se chargent après l'installation de happy-dom.
const { render } = await import("solid-js/web")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ConfigProvider } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { ImageModelsContext } = await import("../../../webview-ui/src/context/image-models")
const { MemoryContext } = await import("../../../webview-ui/src/context/memory")
const { ProviderContext } = await import("../../../webview-ui/src/context/provider")
const { ServerContext } = await import("../../../webview-ui/src/context/server")
const { SessionContext } = await import("../../../webview-ui/src/context/session")
const { default: AboutKiloCodeTab } = await import("../../../webview-ui/src/components/settings/AboutKiloCodeTab")
const { default: AgentBehaviourTab } = await import("../../../webview-ui/src/components/settings/AgentBehaviourTab")
const { default: AutoApproveTab } = await import("../../../webview-ui/src/components/settings/AutoApproveTab")
const { default: BrowserTab } = await import("../../../webview-ui/src/components/settings/BrowserTab")
const { default: CheckpointsTab } = await import("../../../webview-ui/src/components/settings/CheckpointsTab")
const { default: ContextTab } = await import("../../../webview-ui/src/components/settings/ContextTab")
const { default: ModelsTab } = await import("../../../webview-ui/src/components/settings/ModelsTab")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { modeleKua } = await import("../../../webview-ui/src/kua/textes")
const { resolveTemplate } = await import("../../../webview-ui/src/context/language-utils")
const { default: dictionnaireFr } = await import("../../../webview-ui/src/context/language-dictionaries/fr")
const { dict: appEn } = await import("../../../webview-ui/src/i18n/en")
const { dict: uiEn } = await import("@kilocode/kilo-ui/i18n/en")
const { dict: kiloEn } = await import("../../../../kilo-i18n/src/en")

const anglais: Record<string, string> = { ...appEn, ...uiEn, ...kiloEn }
const francais = dictionnaireFr(anglais)
const t = (cle: string, params?: Record<string, string | number>) => {
  const texte = modeleKua("fr", cle, francais, anglais)
  return texte === undefined ? cle : resolveTemplate(texte, params)
}
const language = { locale: () => "fr", setLocale: () => {}, userOverride: () => "", t }
const provider = {
  findModel: () => undefined,
  authStates: () => ({}),
  authMethods: () => ({}),
  connected: () => [],
  failures: () => [],
  loadFailed: () => false,
  providers: () => ({}),
}

const fourni = (name: string, description: string, plus: object = {}) => ({
  name,
  description,
  native: true,
  mode: "primary",
  permission: [],
  ...plus,
})
const TOUS = [
  fourni("code", "The default agent. Executes tools based on configured permissions."),
  fourni("ask", "Get answers and explanations without making changes to the codebase."),
  // Un projet a écrit sa propre description d'un agent fourni.
  fourni("debug", "Le débogueur de ce projet, tel qu'écrit."),
  fourni("orchestrator", "Coordinate complex tasks by delegating to specialized agents in parallel.", { deprecated: true }),
  fourni("plan", "Plan mode. Can only edit plan files; all other filesystem mutations are denied."),
  { name: "relecteur", description: "Reviews my code", native: false, mode: "primary", permission: [] },
]
const session = {
  agents: () => TOUS,
  allAgents: () => TOUS,
  skills: () => [],
  mcpBundles: () => [],
  refreshMcpBundles: () => {},
  refreshSkills: () => {},
  mcpStatus: () => ({}),
  mcpRemoving: () => [],
  mcpAuth: () => ({ busy: [] }),
  mcpLoading: () => null,
}
const memoire = {
  status: () => undefined,
  error: () => undefined,
  loading: () => false,
  pending: () => false,
  enabled: () => false,
  totalTokens: () => 0,
}

const settle = async () => {
  await Promise.resolve()
  await window.happyDOM.waitUntilComplete()
}

async function ouvrir(Page: () => unknown, utilisateur: Config = {}, projet: Config = {}) {
  const racine = document.createElement("div")
  document.body.append(racine)
  render(
    () => (
      <VSCodeProvider>
        <ConfigProvider>
          <LanguageContext.Provider value={language as never}>
            <ProviderContext.Provider value={provider as never}>
              <SessionContext.Provider value={session as never}>
                <ImageModelsContext.Provider value={{ models: () => [] }}>
                  <ServerContext.Provider value={{ goToLogin: () => {}, workspaceDirectory: () => "/projet" } as never}>
                    <MemoryContext.Provider value={memoire as never}>
                      <DialogProvider>
                        <Page />
                      </DialogProvider>
                    </MemoryContext.Provider>
                  </ServerContext.Provider>
                </ImageModelsContext.Provider>
              </SessionContext.Provider>
            </ProviderContext.Provider>
          </LanguageContext.Provider>
        </ConfigProvider>
      </VSCodeProvider>
    ),
    racine,
  )
  await settle()
  post({
    type: "configLoaded",
    config: { ...deepMerge(utilisateur, projet), siens: utilisateur }, // comme le moteur : la mêlée, et la sienne
    globalConfig: utilisateur,
    mergedGlobalConfig: utilisateur,
    projectConfig: projet,
    workspaceConfig: projet,
    features: { indexing: false, sandboxControls: false, backgroundSubagents: false, speechToText: true },
  })
  await settle()
  const attributs = () =>
    [...racine.querySelectorAll("[placeholder]")].map((un) => un.getAttribute("placeholder") ?? "").join(" | ")
  return { racine, texte: () => racine.textContent!.replace(/\u00a0/g, " "), attributs }
}

const absents = (texte: string, interdits: string[]) => {
  for (const mot of interdits) assert(!texte.includes(mot), `encore à l'écran : « ${mot} » dans ${texte}`)
}
const presents = (texte: string, voulus: string[]) => {
  for (const mot of voulus) assert(texte.includes(mot), `absent de l'écran : « ${mot} » dans ${texte}`)
}

const cas = process.argv[2]
if (cas === "a-propos") {
  const exportes: string[] = []
  window.HTMLAnchorElement.prototype.click = function (this: { download: string }) {
    exportes.push(this.download)
  } as never
  const page = await ouvrir(() => <AboutKiloCodeTab port={4096} connectionState="connected" extensionVersion="1" />)
  absents(page.texte(), ["élémétrie", "CLI", "extension", "Reset Read", "aramètre"])
  presents(page.texte(), ["Moteur de Kua", "Réafficher les notifications lues", "Réinitialiser les réglages", "Roo Code"])
  const exporter = [...page.racine.querySelectorAll("button")].find((un) => un.textContent!.includes("Exporter"))
  assert(exporter, "bouton « Exporter » absent")
  exporter.click()
  post({ type: "globalConfigLoaded", config: {} })
  await settle()
  assert.deepEqual(exportes, ["kua-reglages.json"])
} else if (cas === "agents") {
  const page = await ouvrir(AgentBehaviourTab)
  absents(page.texte(), ["Marketplace", "orchestrator", "The default agent", "Get answers", "Plan mode", "custom", "Swarm"])
  presents(page.texte(), [
    "Défaut (code)",
    "L'agent par défaut.",
    "Répond et explique, sans rien modifier dans le code.",
    "Le débogueur de ce projet, tel qu'écrit.",
    "Reviews my code",
    "personnalisé",
    "Tableau partagé entre agents",
  ])
} else if (cas === "agents-choisi") {
  const page = await ouvrir(AgentBehaviourTab, { default_agent: "orchestrator" })
  presents(page.texte(), ["orchestrator"])
  absents(page.texte(), ["Défaut ("])
} else if (cas === "serveurs") {
  const page = await ouvrir(() => <AgentBehaviourTab subtab="mcpServers" />)
  absents(page.texte(), ["Marketplace", "kilo.json"])
  presents(page.texte(), ["fichier de réglages de Kua"])
} else if (cas === "commandes") {
  const page = await ouvrir(() => <AgentBehaviourTab subtab="workflows" />)
  absents(page.texte(), ["opencode", "workflows", "slash"])
  presents(page.texte(), ["fichier de réglages de Kua"])
} else if (cas === "competences") {
  const page = await ouvrir(() => <AgentBehaviourTab subtab="skills" />)
  absents(page.texte(), ["Marketplace"])
  absents(page.attributs(), ["e.g."])
  presents(page.attributs(), ["ex. ./skills", "ex. https://example.com/skills"])
} else if (cas === "autorisations") {
  const page = await ouvrir(AutoApproveTab)
  absents(page.texte(), ["External Directory", "Bash", "Doom Loop", "doom_loop", "external_directory", "Browser Open", "Todoread"])
  presents(page.texte(), ["Dossiers hors du projet", "Commandes de terminal", "Actions répétées", "Liste des tâches"])
} else if (cas === "modeles") {
  const page = await ouvrir(ModelsTab)
  presents(page.texte(), ["Relecteur"])
  absents(page.texte(), ["Orchestrator"])
  assert(page.racine.querySelector('[data-kua="entier"]'), "le modèle de dictée reste dans la colonne étroite")
} else if (cas === "nettoyage") {
  const page = await ouvrir(CheckpointsTab)
  const entier = page.racine.querySelector('button[data-kua="entier"]')
  assert(entier?.textContent?.includes("Lancer le nettoyage maintenant"), "le bouton reste dans la colonne étroite")
} else if (cas === "contexte") {
  const page = await ouvrir(ContextTab)
  absents(page.texte(), ["Storage", "Enable memory"])
  presents(page.texte(), ["Emplacement", "Active la mémoire"])
  presents(page.attributs(), ["ex. **/node_modules/**"])
} else if (cas === "recherche-web") {
  // La recherche est offerte tant que rien n'est écrit : l'interrupteur doit le dire.
  const allume = async (utilisateur: Config) => {
    const page = await ouvrir(BrowserTab, utilisateur)
    const interrupteur = page.racine.querySelector<HTMLInputElement>('input[role="switch"]')
    assert(interrupteur, "l'interrupteur de la recherche web manque")
    return interrupteur.checked
  }
  assert.deepEqual([await allume({}), await allume({ web_search: true }), await allume({ web_search: false })], [true, true, false])
} else assert.fail(`cas inconnu : ${cas}`)

process.exit(0)
