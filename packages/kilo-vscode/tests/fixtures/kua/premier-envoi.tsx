// kua_change: fichier propre à Kua (N1, « le premier envoi part »).
// Le composeur réel (PromptInput) dans le vrai arbre ProviderProvider / SessionProvider, sous happy-dom.
// Les messages de l'extension sont simulés par `post` ; les envois de la vue sont lus sur acquireVsCodeApi().
// Règle : un envoi (message ou commande) fait avant l'arrivée de la liste des modèles est retenu, puis part
// seul quand la liste arrive ; si la liste arrive sans modèle utilisable, le refus actuel reste et le
// brouillon reste dans le composeur.
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { WebviewMessage } from "../../../webview-ui/src/types/messages"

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
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLHeadElement: window.HTMLHeadElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  SVGElement: window.SVGElement,
  MutationObserver: window.MutationObserver,
  IntersectionObserver: window.IntersectionObserver,
  ResizeObserver: window.ResizeObserver,
  CustomEvent: window.CustomEvent,
  customElements: window.customElements,
  Event: window.Event,
  MessageEvent: window.MessageEvent,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  getComputedStyle: window.getComputedStyle.bind(window),
  acquireVsCodeApi: () => api,
})

const { render } = await import("solid-js/web")
const { createSignal, Show } = await import("solid-js")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider } = await import("../../../webview-ui/src/context/session")
const { PromptInput } = await import("../../../webview-ui/src/components/chat/PromptInput")
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { post } = await import("../../../webview-ui/src/utils/webview-message")

const config = {
  config: () => ({}),
  globalConfig: () => ({}),
  globalDraft: () => ({}),
  projectConfig: () => ({}),
  collections: () => ({}),
  settings: () => ({}),
  shortcuts: () => ({ bindings: {}, selection: false }),
  features: () => ({ indexing: false, sandboxControls: false, backgroundSubagents: false }),
  loading: () => false,
  isDirty: () => false,
  saving: () => false,
  saveError: () => null,
  updateConfig: () => {},
  updateGlobalConfig: () => {},
  updateProjectConfig: () => {},
  updateSetting: () => {},
  applySetting: () => {},
  saveConfig: () => {},
  discardConfig: () => {},
}
const language = { locale: () => "en", setLocale: () => {}, userOverride: () => "", t: (key: string) => key }

// Le panneau est monté une fois par cas, comme à l'ouverture de Kua : aucune liste des modèles reçue.
const [mounted, setMounted] = createSignal(false)
const host = document.createElement("div")
document.body.append(host)
const dispose = render(
  () => (
    <Show when={mounted()}>
      <VSCodeProvider>
        <DialogProvider>
          <ServerProvider>
            <ProviderProvider>
              <ConfigContext.Provider value={config as never}>
                <LanguageContext.Provider value={language as never}>
                  <NotificationsProvider>
                    <SessionProvider>
                      <IndexingProvider>
                        <MemoryProvider>
                          <SpeechToTextModelsProvider>
                            <PromptInput boxId="premier-envoi" />
                          </SpeechToTextModelsProvider>
                        </MemoryProvider>
                      </IndexingProvider>
                    </SessionProvider>
                  </NotificationsProvider>
                </LanguageContext.Provider>
              </ConfigContext.Provider>
            </ProviderProvider>
          </ServerProvider>
        </DialogProvider>
      </VSCodeProvider>
    </Show>
  ),
  host,
)

const settle = async () => {
  await Promise.resolve()
  await window.happyDOM.waitUntilComplete()
}
const emit = async (data: { type: string; [key: string]: unknown }) => {
  post(structuredClone(data))
  await settle()
}
const input = () => {
  const element = host.querySelector<HTMLTextAreaElement>("textarea.prompt-input")
  assert(element, "composeur absent")
  return element
}
const type = async (text: string) => {
  input().value = text
  input().dispatchEvent(new window.Event("input", { bubbles: true }))
  await settle()
}
const enter = async () => {
  input().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  await settle()
}
const requests = () => sent.filter((message) => message.type === "sendMessage" || message.type === "sendCommand")
const model = { providerID: "faux", modelID: "faux-modele" }
const providers = (usable: boolean) => ({
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: usable
    ? { faux: { id: "faux", name: "Faux", models: { "faux-modele": { id: "faux-modele", name: "Faux modele" } } } }
    : {},
  connected: usable ? ["faux"] : [],
  defaults: usable ? { faux: "faux-modele" } : {},
  defaultSelection: model,
  authMethods: {},
  authStates: {},
})

// Ouvre le panneau : serveur du moteur connecté, agents et commandes connus, liste des modèles pas encore là.
const open = async () => {
  setMounted(false)
  await settle()
  sent.length = 0
  setMounted(true)
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit({ type: "commandsLoaded", commands: [{ name: "review-test", description: "Test command", hints: [] }] })
  await emit({ type: "recentsLoaded", recents: [model] })
  assert.equal(input().disabled, false, "le composeur doit être actif, serveur connecté")
}

try {
  // Nominal : un message envoyé avant la liste part seul, une fois, quand la liste arrive.
  await open()
  await type("Bonjour")
  await enter()
  assert.equal(requests().length, 0, "rien ne part avant la liste des modèles")
  await emit(providers(true))
  assert.equal(requests().length, 1, "le message retenu part seul à l'arrivée de la liste")
  const message = requests()[0]
  assert(message?.type === "sendMessage")
  assert.equal(message.text, "Bonjour")
  assert.equal(message.providerID, model.providerID)
  assert.equal(message.modelID, model.modelID)
  assert.equal(input().value, "")
  await emit(providers(true))
  assert.equal(requests().length, 1, "une seconde liste ne renvoie pas le message")

  // Limite : une commande envoyée avant la liste part seule aussi, une fois.
  await open()
  await type("/review-test arguments")
  await enter()
  assert.equal(requests().length, 0, "rien ne part avant la liste des modèles")
  await emit(providers(true))
  assert.equal(requests().length, 1, "la commande retenue part seule à l'arrivée de la liste")
  const command = requests()[0]
  assert(command?.type === "sendCommand")
  assert.equal(command.command, "review-test")
  assert.equal(command.arguments, "arguments")

  // Échec : la liste arrive sans modèle utilisable ; rien ne part et le brouillon reste dans le composeur.
  await open()
  await type("Sans modèle")
  await enter()
  await emit(providers(false))
  assert.equal(requests().length, 0, "aucun envoi sans modèle utilisable")
  assert.equal(input().value, "Sans modèle", "le brouillon refusé reste dans le composeur")
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
