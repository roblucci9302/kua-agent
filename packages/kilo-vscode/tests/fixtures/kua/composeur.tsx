// kua_change: fichier propre à Kua (N3, « le composeur »).
// Le composeur réel (PromptInput) dans le vrai arbre de contextes, avec le vrai LanguageProvider (dictionnaire
// de Kua compris), sous happy-dom. Les messages de l'extension sont simulés par `post`.
// Règles : l'invite est celle de Kua, en français pour « fr » et en anglais sinon, sans touche de raccourci
// même quand Kilo en suggérerait une ; le mode Code s'appelle « Agent » ; la variante de raisonnement,
// l'indexation, « améliorer la demande » et le bouclier d'auto-approbation (N4) ne sont pas dans la barre.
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
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { post } = await import("../../../webview-ui/src/utils/webview-message")

// Un raccourci connu pour revenir au composeur : composeur sans focus, Kilo le suggère dans son invite
// (`prompt.placeholder.hint`) et le dessine en touches. L'indexation est offerte, comme quand elle est en marche.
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
                            <PromptInput boxId="composeur" />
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

const visibles = (selector: string) => Array.from(host.querySelectorAll(selector))
const texte = (selector: string) => host.querySelector(selector)?.textContent?.trim()

const verifier = (locale: string, invite: string) => {
  // Invite de Kua, la même que la langue soit chargée ou non (pas de reste du texte de Kilo).
  assert.equal(input().getAttribute("placeholder"), invite, `invite en « ${locale} »`)
  // Aucune touche de raccourci : ni la copie de l'invite en touches, ni de touche dans le composeur.
  assert.equal(visibles(".prompt-input-placeholder").length, 0, `copie de l'invite en touches (« ${locale} »)`)
  assert.equal(visibles(".shortcut-keys").length, 0, `touche de raccourci (« ${locale} »)`)
  assert.equal(input().classList.contains("prompt-input--keycaps"), false, `invite native masquée (« ${locale} »)`)
  // Mode Code : « Agent », en français comme en anglais.
  assert.equal(texte(".mode-switcher-trigger-label"), "Agent", `libellé du mode Code (« ${locale} »)`)
  // Trois boutons masqués (décision 23).
  assert.equal(visibles('.prompt-selector[data-part="variant"] [data-slot="popover-trigger"]').length, 0, "variante")
  assert.equal(visibles('[data-icon="database"], .prompt-indexing-button').length, 0, "indexation")
  assert.equal(visibles('[data-icon="wand-sparkles"]').length, 0, "améliorer la demande")
  assert.equal(visibles('[data-icon="shield"]').length, 0, "bouclier d'auto-approbation (N4)")
}

try {
  // Nominal : français.
  await open("fr")
  verifier("fr", INVITE.fr)

  // Nominal : anglais.
  await open("en")
  verifier("en", INVITE.en)

  // Limite : une langue que Kua ne parle pas (allemand) prend l'anglais de Kua, jamais le texte de Kilo.
  await open("de")
  verifier("de", INVITE.en)

  // Échec : serveur perdu, le texte de Kilo qui le dit reste (le dictionnaire de Kua ne le remplace pas).
  await emit({ type: "connectionState", state: "error" })
  const erreur = input().getAttribute("placeholder") ?? ""
  assert.notEqual(erreur, INVITE.en, "l'invite ne doit pas cacher l'échec de connexion")
  assert.notEqual(erreur, "", "un texte doit dire l'échec de connexion")
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
