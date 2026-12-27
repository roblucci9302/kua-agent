// kua_change: fichier propre à Kua (M4b-1, « Kua répond par notre serveur »).
// Le modèle d'une conversation neuve, dans le composeur réel (vrai arbre ProviderProvider / SessionProvider, sous
// happy-dom ; décor de premier-envoi.tsx). Notre configuration pose toujours un modèle par défaut (`model`) : le dernier
// choix de l'utilisateur, gardé par l'extension (`recentsLoaded`), passe avant lui s'il est encore proposé ; sinon le
// défaut sert. Le choix global des réglages passe avant le dernier choix, et un modèle propre au mode reste devant.
// L'argument `global` joue les cas du choix global ; `relecture`, « Recharger » : la liste est relue, le modèle reste affiché.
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

let reglages: Record<string, unknown> = {}
let globaux: Record<string, unknown> = {}
const config = {
  config: () => reglages,
  globalConfig: () => globaux,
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
                            <PromptInput boxId="choix-modele" />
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
const envois = () => sent.filter((message) => message.type === "sendMessage")

const DEFAUT = { providerID: "kua", modelID: "qwen/qwen4-max" }
const CHOISI = { providerID: "kua", modelID: "qwen/qwen3.8-flash" }
const RETIRE = { providerID: "kua", modelID: "qwen/retire" }
const ANCIEN = { providerID: "kilo", modelID: "kilo-auto/free" }
const LISTE = {
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: {
    kua: {
      id: "kua",
      name: "Kua",
      models: {
        [DEFAUT.modelID]: { id: "qwen4-max", name: "Qwen4 Max" },
        [CHOISI.modelID]: { id: "qwen3.8-flash", name: "Qwen3.8 Flash" },
      },
    },
  },
  connected: ["kua"],
  defaults: { kua: DEFAUT.modelID },
  defaultSelection: DEFAUT,
  authMethods: {},
  authStates: {},
}
const reference = ({ providerID, modelID }: typeof DEFAUT) => `${providerID}/${modelID}`

/** Ouvre une conversation neuve, envoie « Bonjour », et rend le modèle de la demande partie. */
const modeleEnvoye = async (
  recents: (typeof DEFAUT)[],
  agent: Record<string, unknown> = {},
  global?: typeof DEFAUT,
) => {
  globaux = global ? { model: reference(global) } : {}
  // Comme le moteur : un choix global de la liste est gardé, sinon notre défaut.
  reglages = { model: reference(global && global.modelID in LISTE.providers.kua.models ? global : DEFAUT), agent }
  setMounted(false)
  await settle()
  sent.length = 0
  setMounted(true)
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit({ type: "recentsLoaded", recents })
  await emit(LISTE)
  await type("Bonjour")
  await enter()
  assert.equal(envois().length, 1, "une demande est partie")
  const envoi = envois()[0]
  assert(envoi?.type === "sendMessage")
  return `${envoi.providerID}/${envoi.modelID}`
}

/** Le modèle écrit sur le bouton du composeur. */
const affiche = () =>
  host.querySelector('.prompt-selector[data-part="model"] .model-selector-trigger-label')?.textContent?.trim()

try {
  if (process.argv[2] === "relecture") {
    for (const [recents, nom] of [
      [[], "Qwen4 Max"],
      [[CHOISI], "Qwen3.8 Flash"],
    ] as const) {
      await modeleEnvoye([...recents])
      assert.equal(affiche(), nom, "avant la relecture")
      await emit({ type: "providersLoading" })
      assert.equal(affiche(), nom, "pendant la relecture")
      await emit(LISTE)
      assert.equal(affiche(), nom, "après la relecture")
    }
    await emit({ type: "providersReset" })
    assert.equal(affiche()?.includes("Qwen"), false, "un autre projet : plus aucun modèle de l'ancien")
  } else if (process.argv[2] === "global") {
    assert.equal(
      await modeleEnvoye([DEFAUT], {}, CHOISI),
      reference(CHOISI),
      "le choix global passe avant le dernier choix",
    )
    assert.equal(
      await modeleEnvoye([CHOISI], {}, RETIRE),
      reference(CHOISI),
      "un choix global qui n'est plus proposé : le dernier choix, avant le défaut",
    )
    assert.equal(
      await modeleEnvoye([], { code: { model: reference(DEFAUT) } }, CHOISI),
      reference(DEFAUT),
      "le modèle propre au mode reste devant le choix global",
    )
  } else {
    assert.equal(await modeleEnvoye([]), reference(DEFAUT), "sans choix : le défaut du serveur")
    assert.equal(await modeleEnvoye([CHOISI, DEFAUT]), reference(CHOISI), "un choix encore proposé est gardé")
    assert.equal(await modeleEnvoye([RETIRE]), reference(DEFAUT), "un choix qui n'est plus proposé : le défaut")
    assert.equal(await modeleEnvoye([ANCIEN]), reference(DEFAUT), "un choix d'avant Kua : le défaut")
    assert.equal(
      await modeleEnvoye([DEFAUT], { code: { model: reference(CHOISI) } }),
      reference(CHOISI),
      "le modèle propre au mode reste devant",
    )
  }
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
