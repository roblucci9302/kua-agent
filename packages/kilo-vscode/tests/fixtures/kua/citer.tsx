// kua_change: fichier propre à Kua (« citer un passage »).
// Le bouton « Citer » (kua/citer-bouton.tsx) à côté du composeur réel, dans le vrai arbre de contextes, sous happy-dom.
// La sélection est posée à la main : happy-dom ne sélectionne pas à la souris. Scénario en argument : ajout ou envoi.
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
const { LanguageProvider } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider } = await import("../../../webview-ui/src/context/session")
const { PromptInput } = await import("../../../webview-ui/src/components/chat/PromptInput")
const { CiterKua } = await import("../../../webview-ui/src/kua/citer-bouton")
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { post } = await import("../../../webview-ui/src/utils/webview-message")

// Un raccourci connu pour revenir au composeur : composeur sans focus, Kilo le suggère dans son invite
// (`prompt.placeholder.hint`) et le dessine en touches. L'indexation est offerte, comme quand elle est en marche.
// Voir copie.tsx : le `postMessage` de la page à elle-même est tenu pour sûr par le navigateur, pas par happy-dom.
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
  shortcuts: () => ({ bindings: { focusChatInput: "⌘L" }, selection: false }),
  features: () => ({ indexing: true, sandboxControls: false, backgroundSubagents: false }),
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

const INVITE = {
  fr: "Demande à Kua, @ pour un fichier, / pour une commande",
  en: "Ask Kua, @ for a file, / for a command",
}

const [langue, setLangue] = createSignal<string | undefined>(undefined)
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
                <LanguageProvider languageOverride={langue}>
                  <NotificationsProvider>
                    <SessionProvider>
                      <IndexingProvider>
                        <MemoryProvider>
                          <SpeechToTextModelsProvider>
                            <div class="chat-view">
                              <div class="message-list">
                                <div data-component="text-part">
                                  <div data-slot="text-part-body">Un passage</div>
                                </div>
                              </div>
                              <PromptInput boxId="composeur" />
                              <CiterKua />
                            </div>
                          </SpeechToTextModelsProvider>
                        </MemoryProvider>
                      </IndexingProvider>
                    </SessionProvider>
                  </NotificationsProvider>
                </LanguageProvider>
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
const model = { providerID: "faux", modelID: "faux-modele" }
// Le faux modèle a des variantes de raisonnement : Kilo montre alors son sélecteur de variante.
const providers = {
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: {
    faux: {
      id: "faux",
      name: "Faux",
      models: {
        "faux-modele": {
          id: "faux-modele",
          name: "Faux modele",
          variants: { rapide: { reasoningEffort: "low" }, profond: { reasoningEffort: "high" } },
        },
      },
    },
  },
  connected: ["faux"],
  defaults: { faux: "faux-modele" },
  defaultSelection: model,
  authMethods: {},
  authStates: {},
}

// Ouvre le panneau dans une langue : serveur connecté, modes Code et Plan, Code choisi, liste des modèles là.
const open = async (locale: string) => {
  setMounted(false)
  setLangue(locale)
  await settle()
  sent.length = 0
  setMounted(true)
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }, { name: "plan" }], defaultAgent: "code" })
  await emit({ type: "recentsLoaded", recents: [model] })
  await emit(providers)
  assert.equal(input().disabled, false, "le composeur doit être actif, serveur connecté")
  // Le composeur prend le focus à l'ouverture ; sans focus, Kilo suggère le raccourci qui y ramène.
  input().blur()
  await settle()
  assert.notEqual(document.activeElement, input(), "le composeur ne doit pas avoir le focus (raccourci suggéré)")
}


const passage = () => {
  const bloc = host.querySelector('[data-slot="text-part-body"]')
  assert(bloc, "réponse absente")
  return bloc
}
let choisi = ""
Object.defineProperty(document, "getSelection", {
  value: () => {
    const range = document.createRange()
    if (choisi) range.selectNodeContents(passage())
    return { rangeCount: choisi ? 1 : 0, isCollapsed: !choisi, getRangeAt: () => range, toString: () => choisi }
  },
})

async function citer(texte: string) {
  choisi = texte
  document.dispatchEvent(new Event("selectionchange"))
  const bouton = document.querySelector<HTMLButtonElement>('button[data-kua="citer"]')
  assert(bouton && !bouton.hidden, "bouton « Citer » absent")
  assert.equal(bouton.textContent, "Citer")
  choisi = ""
  bouton.click()
  await settle()
}

async function ecrire(texte: string) {
  input().value = texte
  input().dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event) // type de happy-dom
  await settle()
}

const envois = () => sent.filter((message) => message.type === "sendMessage")

try {
  await open("fr")
  if (process.argv[2] === "ajout") {
    await citer("Un passage")
    assert.equal(input().value, "> Un passage\n\n", "composeur vide")
    assert.equal(input().selectionStart, input().value.length, "curseur après la citation")
    assert.equal(document.activeElement, input(), "le composeur prend la main")
    await ecrire("Mon brouillon")
    await citer("Un\n\nDeux")
    assert.equal(input().value, "Mon brouillon\n\n> Un\n>\n> Deux\n\n", "le brouillon reste, la citation suit")
    assert.equal(envois().length, 0, "rien ne part")
  } else {
    await citer("Premier")
    await citer("Second")
    assert.equal(input().value, "> Premier\n\n> Second\n\n")
    await ecrire(`${input().value}Pourquoi ?`)
    input().dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event, // idem
    )
    await settle()
    const [envoi, ...autres] = envois()
    assert(envoi && autres.length === 0, "un seul envoi")
    assert.equal(envoi.type === "sendMessage" && envoi.text, "> Premier\n\n> Second\n\nPourquoi ?")
  }
} finally {
  dispose()
  await window.happyDOM.close()
}
process.exit(0)
