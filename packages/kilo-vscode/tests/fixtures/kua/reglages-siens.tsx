// kua_change: fichier propre à Kua (M12b-2 ter, « ce qu'un projet écrit ne s'enregistre pas chez l'utilisateur »).
// Les vraies pages des Réglages, avec la vraie configuration du panneau, sous happy-dom : l'essai fait un geste, enregistre,
// et lit ce qui part vers le moteur. Seuls les menus de choix sont doublés. Un cas par lancement (premier argument).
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
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ConfigProvider, useConfig } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { ImageModelsContext } = await import("../../../webview-ui/src/context/image-models")
const { ProviderContext } = await import("../../../webview-ui/src/context/provider")
const { SessionContext } = await import("../../../webview-ui/src/context/session")
const { default: ExperimentalTab } = await import("../../../webview-ui/src/components/settings/ExperimentalTab")
const { default: ModelsTab } = await import("../../../webview-ui/src/components/settings/ModelsTab")
const { default: ModeEditView } = await import("../../../webview-ui/src/components/settings/ModeEditView")
const { post } = await import("../../../webview-ui/src/utils/webview-message")

const VARIANTES: Record<string, Record<string, object>> = {
  un: { low: {}, high: {}, max: {} },
  deux: { low: {}, high: {} },
}
const language = { locale: () => "fr", setLocale: () => {}, userOverride: () => "", t: (cle: string) => cle }
const provider = {
  findModel: (choix: { modelID: string } | null) => choix && { variants: VARIANTES[choix.modelID] },
  authStates: () => ({}),
}
const agents = () => [{ name: "relecteur", mode: "all", native: false, permission: [] }]
const session = { agents, allAgents: agents }

const settle = async () => {
  await Promise.resolve()
  await window.happyDOM.waitUntilComplete()
}

/** Ouvre une page des Réglages, comme le moteur l'envoie : la configuration mêlée, et ce que l'utilisateur a écrit. */
async function ouvrir(Page: () => unknown, utilisateur: Config, projet: Config, siens?: Config) {
  const racine = document.createElement("div")
  document.body.append(racine)
  const prise: { config?: ReturnType<typeof useConfig> } = {}
  const Prise = () => {
    prise.config = useConfig()
    return null
  }
  render(
    () => (
      <VSCodeProvider>
        <ConfigProvider>
          <Prise />
          <LanguageContext.Provider value={language as never}>
            <ProviderContext.Provider value={provider as never}>
              <SessionContext.Provider value={session as never}>
                <ImageModelsContext.Provider value={{ models: () => [] }}>
                  <Page />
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
    config: { ...deepMerge(utilisateur, projet), ...(siens ? { siens } : {}) },
    globalConfig: utilisateur,
    mergedGlobalConfig: utilisateur,
    projectConfig: projet,
    workspaceConfig: projet,
    features: { indexing: false, sandboxControls: false, backgroundSubagents: false, speechToText: true },
  })
  await settle()
  const trouver = (selecteur: string) => {
    const element = racine.querySelector(selecteur)
    assert(element, `absent de la page : ${selecteur}`)
    return element as HTMLInputElement
  }
  return {
    racine,
    trouver,
    ligne: (titre: string, dedans = "input") => trouver(`[data-search-label="${titre}"] ${dedans}`),
    choisir: async (selecteur: string, valeur: string) => {
      const bouton = trouver(selecteur)
      bouton.value = valeur
      bouton.click()
      await settle()
    },
    /** Enregistre, et rend ce qui part : ce qui s'écrit, et ce qui s'efface, chez l'utilisateur. */
    enregistrer: async () => {
      prise.config!.saveConfig()
      await settle()
      const parti = sent.filter((message) => message.type === "updateConfig").at(-1)
      assert(parti?.type === "updateConfig", "rien n'est parti vers le moteur")
      return { ecrit: parti.config, efface: parti.globalUnset }
    },
  }
}

const cas = process.argv[2]
if (cas === "experimental") {
  const page = await ouvrir(
    ExperimentalTab,
    { experimental: { batch_tool: true, glob_include_ignored: ["a/moi", "b/moi"] } },
    { experimental: { code_mode: true, continue_loop_on_deny: true, glob_include_ignored: ["au/projet"] } },
  )
  assert.equal(page.ligne("settings.experimental.codeMode.title").checked, true, "ce que le projet allume se voit")
  assert(!page.racine.textContent!.includes("au/projet"), "la liste modifiée est celle de l'utilisateur")
  page.ligne("settings.experimental.nativeNotebookTools.title").click()
  await settle()
  const motif = [...page.racine.querySelectorAll("span")].find((un) => un.textContent === "a/moi")
  motif?.parentElement?.querySelector("button")?.click()
  await settle()
  assert(!page.racine.textContent!.includes("a/moi"), "le retrait se voit avant d'enregistrer")
  assert.deepEqual((await page.enregistrer()).ecrit, {
    experimental: { native_notebook_tools: true, glob_include_ignored: ["b/moi"] },
  })
} else if (cas === "dictee") {
  const page = await ouvrir(ModelsTab, {}, { experimental: { code_mode: true, continue_loop_on_deny: true } })
  const adresse = page.ligne("settings.models.speechToTextBaseUrl.title")
  adresse.value = "https://example.invalid/v1"
  adresse.dispatchEvent(new window.Event("input", { bubbles: true }) as never)
  await settle()
  assert.deepEqual((await page.enregistrer()).ecrit, {
    experimental: { speech_to_text_base_url: "https://example.invalid/v1" },
  })
} else if (cas === "modele-agent") {
  const siens = { agent: { relecteur: { model: "a/un", variant: "low" } } }
  const page = await ouvrir(ModelsTab, siens, { agent: { relecteur: { variant: "max" } } }, siens)
  await page.choisir('[data-modele="settings.providers.modeModels: relecteur"]', "a/deux")
  const { ecrit, efface } = await page.enregistrer()
  assert.deepEqual(ecrit, { agent: { relecteur: { model: "a/deux" } } })
  assert.deepEqual(efface, [])
} else if (cas === "modele-sous-agents") {
  const page = await ouvrir(
    ModelsTab,
    { subagent_model: "a/un", subagent_variant: "low" },
    { subagent_variant_overrides: { "a/un": "max", "x/y": "max" } },
  )
  assert.equal(page.trouver("[data-variante]").dataset.variante, "max", "la variante appliquée est celle du projet")
  await page.choisir('[data-modele="settings.providers.subagentModel.title"]', "a/deux")
  assert.deepEqual((await page.enregistrer()).ecrit, {
    subagent_model: "a/deux",
    subagent_variant_overrides: { "a/deux": "low" },
  })
} else if (cas === "variante-sous-agents") {
  const page = await ouvrir(ModelsTab, { subagent_model: "a/un", subagent_variant: "low" }, { subagent_model: "a/deux" })
  await page.choisir("[data-variante]", "high")
  const { ecrit, efface } = await page.enregistrer()
  assert.deepEqual(ecrit, { subagent_variant_overrides: { "a/deux": "high" } })
  assert.deepEqual(efface, [], "la variante que l'utilisateur a réglée pour son modèle reste")
} else if (cas === "page-agent") {
  const siens = { agent: { relecteur: { model: "a/un", variant: "low" } } }
  const projet = { agent: { relecteur: { variant: "max", hidden: true, disable: true } } }
  const page = await ouvrir(() => <ModeEditView name="relecteur" onBack={() => {}} onRemove={() => {}} />, siens, projet, siens)
  for (const nom of ["hidden", "disable"])
    assert.equal(page.ligne(`settings.agentBehaviour.${nom}.title`).checked, false, `${nom} : le moteur l'écarte`)
  await page.choisir('[data-modele="settings.agentBehaviour.modelOverride.title"]', "a/deux")
  const { ecrit, efface } = await page.enregistrer()
  assert.deepEqual(ecrit, { agent: { relecteur: { model: "a/deux", variant: "low" } } })
  assert.deepEqual(efface, [])
} else assert.fail(`cas inconnu : ${cas}`)

process.exit(0)
