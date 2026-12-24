// kua_change: fichier propre à Kua (M4b-3, « les restes de Kilo »).
// Ce que la vue ne doit plus montrer, sur les vrais composants sous happy-dom : la page des Réglages (Settings), la
// carte d'erreur du fil (ErrorDisplay) et le bouton du menu des modèles (ModelSelectorBase). Un cas par lancement
// (premier argument).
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
  NodeFilter: window.NodeFilter,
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

// Les modules de la vue lisent `window` à l'import : ils se chargent après l'installation de happy-dom.
const { render } = await import("solid-js/web")
const { createSignal } = await import("solid-js")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider } = await import("../../../webview-ui/src/context/session")
const { default: Settings } = await import("../../../webview-ui/src/components/settings/Settings")
const { ErrorDisplay } = await import("../../../webview-ui/src/components/chat/ErrorDisplay")
const { ModelSelectorBase } = await import("../../../webview-ui/src/components/shared/ModelSelector")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")
const { dict: fr } = await import("../../../webview-ui/src/i18n/fr")
const { dict: en } = await import("../../../webview-ui/src/i18n/en")

const cas = process.argv[2] ?? ""
const demande = process.argv[3]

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
  clearSaveError: () => {},
}
// Comme context/language.tsx : le texte de Kua d'abord, puis le dictionnaire de Kilo de la langue. La recherche des
// réglages se juge en anglais, la langue de ses mots-clés.
const langue = cas === "recherche" || demande === "en" ? "en" : "fr"
const dictionnaire: Record<string, string> = langue === "fr" ? { ...en, ...fr } : en
const t = (cle: string) => texteKua(langue, cle) ?? dictionnaire[cle] ?? cle
const language = { locale: () => langue, setLocale: () => {}, userOverride: () => "", t }

const [onglet, setOnglet] = createSignal<string | undefined>(cas === "onglet-demande" ? demande : undefined)
const ERREUR = { name: "ProviderAuthError", data: { providerID: "kua", message: "Unauthorized" } }

const vue = () => {
  if (cas === "acces") return <ErrorDisplay error={ERREUR as never} />
  if (cas === "aucun-modele")
    return <ModelSelectorBase value={null} onSelect={() => {}} placement="bottom-start" portal={false} />
  if (cas === "repli-indexation") return <Settings tab="indexing" />
  return <Settings tab={onglet()} />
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
                  <SessionProvider>{vue()}</SessionProvider>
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

// Les onglets des Réglages sont chargés à la demande.
const settle = async () => {
  for (let tour = 0; tour < 3; tour += 1) {
    await new Promise((fin) => setTimeout(fin, 20))
    await window.happyDOM.waitUntilComplete()
  }
}
const emit = async (data: { type: string; [key: string]: unknown }) => {
  post(structuredClone(data))
  await settle()
}

const onglets = () => [...host.querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute("aria-label"))
const choisi = () => host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("aria-label")
const RETIRES = () => [t("settings.providers.title"), t("settings.autocomplete.title")]

async function chercher(mots: string) {
  const champ = host.querySelector('[data-slot="settings-search-slot"] input') as HTMLInputElement | null
  assert(champ, "champ de recherche absent")
  champ.value = mots
  champ.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event)
  await settle()
  const resultats = host.querySelector('[data-component="settings-search-results"]')
  assert(resultats, `résultats absents pour « ${mots} »`)
  return {
    groupes: [...resultats.querySelectorAll('[data-slot="settings-search-group-title"]')].map((e) => e.textContent),
    titres: [...resultats.querySelectorAll('[data-slot="settings-search-result-title"]')].map((e) => e.textContent),
  }
}

try {
  await settle()

  if (cas === "onglets") {
    assert(onglets().includes(t("settings.models.title")), `onglet Modèles absent : ${onglets().join(", ")}`)
    for (const titre of RETIRES()) assert(!onglets().includes(titre), `onglet « ${titre} » encore là`)
  }

  if (cas === "onglet-demande") {
    const modeles = t("settings.models.title")
    assert.equal(choisi(), modeles, `onglet « ${demande} » demandé à l'ouverture`)
    // Témoin : un onglet gardé s'ouvre toujours, puis le même retiré redemandé (navigate) retombe sur Modèles.
    setOnglet("display")
    await settle()
    assert.equal(choisi(), t("settings.display.title"))
    setOnglet(demande)
    await settle()
    assert.equal(choisi(), modeles, `onglet « ${demande} » demandé page ouverte`)
    assert(
      [...host.querySelectorAll("h3")].some((titre) => titre.textContent === modeles),
      "contenu de l'onglet Modèles absent",
    )
  }

  if (cas === "repli-indexation") {
    assert.equal(choisi(), t("settings.models.title"), "repli de l'onglet indexation")
    const note = sent.findLast((message) => message.type === "settingsTabChanged") as { tab?: string } | undefined
    assert.equal(note?.tab, "models", "onglet mémorisé après le repli")
  }

  if (cas === "recherche") {
    for (const mots of ["provider", "api key", "connect", "autocomplete", "inline", "completion"]) {
      const { groupes, titres } = await chercher(mots)
      for (const titre of RETIRES()) assert(!groupes.includes(titre), `« ${mots} » mène à l'onglet « ${titre} »`)
      assert(!titres.includes(t("settings.autocomplete.model.title")), `« ${mots} » trouve le modèle d'autocomplétion`)
    }
    // Témoin : la recherche marche toujours.
    assert((await chercher("default model")).titres.includes(t("settings.providers.defaultModel.title")))
  }

  if (cas === "modeles") {
    const texte = host.textContent ?? ""
    assert(texte.includes(t("settings.providers.defaultModel.title")), "onglet Modèles pas affiché")
    assert(!texte.includes(t("settings.autocomplete.model.title")), "ligne du modèle d'autocomplétion encore là")
  }

  if (cas === "acces") {
    // Comme si le moteur annonçait une façon de se connecter à notre fournisseur.
    await emit({
      type: "providersLoaded",
      providers: { kua: { id: "kua", name: "Kua", models: {} } },
      connected: ["kua"],
      defaults: {},
      defaultSelection: { providerID: "kua", modelID: "x" },
      authMethods: { kua: [{ type: "api", label: "API key" }] },
      authStates: {},
    })
    assert.equal(host.querySelector('[data-component="auth-prompt"]'), null, "invite à connecter un fournisseur")
    const carte = host.querySelector('[data-kua="carte-erreur"]')
    assert(carte, "carte de Kua absente")
    assert.equal(carte.getAttribute("data-cas"), "cle")
    assert.equal(carte.querySelector('[data-slot="kua-erreur-titre"]')?.textContent?.trim(), "Kua n'a pas accès à ce modèle")
    assert.equal(host.querySelectorAll("button").length, 0, "aucun bouton sans reprise possible")
  }

  if (cas === "aucun-modele") {
    const texte = host.textContent ?? ""
    assert(texte.includes(langue === "fr" ? "Aucun modèle" : "No model"), `libellé attendu absent : ${texte}`)
    assert(!/fournisseur|provider/i.test(texte), `« fournisseur » encore affiché : ${texte}`)
  }
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
