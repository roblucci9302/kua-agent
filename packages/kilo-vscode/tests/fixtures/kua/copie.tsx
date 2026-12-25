// kua_change: fichier propre à Kua (« les finitions du panneau »).
// La copie d'une conversation, dans le vrai arbre SessionProvider / LocalTabsProvider / PromptInput, sous happy-dom.
// Le pont fait ce que fait App.tsx : `ouvrirCopie` à chaque message. L'extension est simulée par `post`.
// Un scénario par lancement (premier argument).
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
const { VSCodeProvider, useVSCode } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider, useSession } = await import("../../../webview-ui/src/context/session")
const { LocalTabsProvider, useLocalTabs } = await import("../../../webview-ui/src/context/local-tabs")
const { PromptInput } = await import("../../../webview-ui/src/components/chat/PromptInput")
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { ouvrirCopie } = await import("../../../webview-ui/src/kua/copie")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { onCleanup } = await import("solid-js")

// Le panneau écoute les seuls messages de confiance (utils/webview-message.ts). Le navigateur tient pour tel un
// `postMessage` de la page à elle-même, happy-dom non : la fixture le livre comme lui, après coup.
Object.defineProperty(window, "postMessage", {
  value: (message: unknown) => window.setTimeout(() => post(message), 0),
})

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
const language = { locale: () => "fr", setLocale: () => {}, userOverride: () => "", t: (key: string) => key }

let session!: ReturnType<typeof useSession>
let onglets!: NonNullable<ReturnType<typeof useLocalTabs>>
const Pont = () => {
  session = useSession()
  onglets = useLocalTabs()!
  const vscode = useVSCode()
  onCleanup(vscode.onMessage((message) => ouvrirCopie(message, { tabs: onglets, session, show: () => {} })))
  return <PromptInput boxId="copie" />
}

const host = document.createElement("div")
document.body.append(host)
const dispose = render(
  () => (
    <VSCodeProvider>
      <DialogProvider>
        <ServerProvider>
          <ProviderProvider>
            <ConfigContext.Provider value={config as never}>
              <LanguageContext.Provider value={language as never}>
                <NotificationsProvider>
                  <SessionProvider>
                    <LocalTabsProvider>
                      <IndexingProvider>
                        <MemoryProvider>
                          <SpeechToTextModelsProvider>
                            <Pont />
                          </SpeechToTextModelsProvider>
                        </MemoryProvider>
                      </IndexingProvider>
                    </LocalTabsProvider>
                  </SessionProvider>
                </NotificationsProvider>
              </LanguageContext.Provider>
            </ConfigContext.Provider>
          </ProviderProvider>
        </ServerProvider>
      </DialogProvider>
    </VSCodeProvider>
  ),
  host,
)

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve()
    await window.happyDOM.waitUntilComplete()
  }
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
const envois = () => sent.filter((message) => message.type === "sendMessage" || message.type === "sendCommand")

const IMAGE = "data:image/png;base64,iVBORw0KGgo="
const date = "2026-01-02T03:04:05.000Z"
const conversation = (id: string) => ({ id, title: id, createdAt: date, updatedAt: date })
const demande = (id: string, parts: Record<string, unknown>[]) => ({
  id,
  sessionID: "source",
  role: "user",
  createdAt: date,
  time: { created: 1 },
  parts: parts.map((part, rang) => ({ id: `${id}-${rang}`, sessionID: "source", messageID: id, ...part })),
})
const messages = [
  demande("msg_1", [{ type: "text", text: "Premier message" }]),
  demande("msg_2", [
    { type: "text", text: "Regarde cette image" },
    { type: "file", mime: "image/png", url: IMAGE, filename: "ecran.png" },
  ]),
]

const creer = (id: string) => emit({ type: "sessionCreated", session: conversation(id) })
const aller = async (id: string) => {
  onglets.open(id)
  await settle()
}
/** La réponse de l'extension à une demande de copie ; `messageID` absent : la conversation entière. */
const copier = async (messageID?: string) => {
  await creer("copie")
  await emit({ type: "sessionForked", sessionID: "copie", forkedFromID: "source", messageID })
  await emit({ type: "messagesLoaded", sessionID: "copie", messages: [] })
  assert.equal(session.currentSessionID(), "copie", "la copie doit être ouverte")
}
/** Envoie ce que porte la zone de saisie et rend le message parti. */
const envoyer = async () => {
  await enter()
  assert.equal(envois().length, 1, "un seul envoi, sur Entrée")
  const parti = envois()[0]
  assert(parti?.type === "sendMessage")
  assert.equal(parti.sessionID, "copie")
  return parti
}

const scenarios: Record<string, () => Promise<void>> = {
  "texte et image": async () => {
    await copier("msg_2")
    assert.equal(input().value, "Regarde cette image")
    assert.equal(envois().length, 0, "rien ne part tout seul")
    const parti = await envoyer()
    assert.equal(parti.text, "Regarde cette image")
    assert.deepEqual(
      parti.files?.map((file) => file.url),
      [IMAGE],
    )
  },
  "premier message": async () => {
    await copier("msg_1")
    assert.equal(session.messages().length, 0, "la copie est vide")
    assert.equal(input().value, "Premier message")
    assert.equal(envois().length, 0, "rien ne part tout seul")
  },
  "brouillons intacts": async () => {
    await type("brouillon de la source")
    // La réponse arrive alors qu'on écrit déjà dans une autre conversation.
    await creer("autre")
    await aller("autre")
    await type("brouillon d'une autre conversation")
    await copier("msg_2")
    assert.equal(input().value, "Regarde cette image")
    await aller("autre")
    assert.equal(input().value, "brouillon d'une autre conversation")
    await aller("source")
    assert.equal(input().value, "brouillon de la source")
    await aller("copie")
    assert.equal(input().value, "Regarde cette image")
    assert.equal(envois().length, 0, "rien ne part tout seul")
  },
  "conversation entière": async () => {
    await type("brouillon de la source")
    await copier()
    assert.equal(input().value, "")
    assert.equal(envois().length, 0, "rien ne part tout seul")
    await aller("source")
    assert.equal(input().value, "brouillon de la source")
  },
  "guide tapé en entier": async () => {
    await emit({
      type: "commandsLoaded",
      commands: [{ name: "kilo-config", description: "Guide for configuring", source: "skill", hints: [] }],
    })
    await type("/kilo-config")
    await enter()
    assert.equal(envois().length, 1)
    const parti = envois()[0]
    assert.equal(parti?.type, "sendCommand", "la commande part comme une commande, pas comme un message")
    assert(parti?.type === "sendCommand")
    assert.equal(parti.command, "kilo-config")
  },
}

try {
  const model = { providerID: "faux", modelID: "faux-modele" }
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit({ type: "recentsLoaded", recents: [model] })
  await emit({
    type: "providersLoaded",
    ready: true,
    organizationId: null,
    providers: {
      faux: { id: "faux", name: "Faux", models: { "faux-modele": { id: "faux-modele", name: "Faux modele" } } },
    },
    connected: ["faux"],
    defaults: { faux: "faux-modele" },
    defaultSelection: model,
    authMethods: {},
    authStates: {},
  })
  await creer("source")
  await aller("source")
  await emit({ type: "messagesLoaded", sessionID: "source", messages })
  assert.equal(session.messages().length, 2)
  sent.length = 0

  const jouer = scenarios[process.argv[2]!]
  assert(jouer, "scénario inconnu")
  await jouer()
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
