// kua_change: fichier propre à Kua (M12b-2 ter, « ce qu'un projet écrit ne s'enregistre pas chez l'utilisateur »).
// Les vraies pages des Réglages, avec la vraie configuration du panneau, sous happy-dom : l'essai fait un geste, enregistre,
// et lit ce qui part vers le moteur. Seuls les menus de choix sont doublés. Un cas par lancement (premier argument).
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { Config, ConfigCollections, McpConfig, WebviewMessage } from "../../../webview-ui/src/types/messages"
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
const { ConfigProvider, useConfig } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { ImageModelsContext } = await import("../../../webview-ui/src/context/image-models")
const { MemoryContext } = await import("../../../webview-ui/src/context/memory")
const { ProviderContext } = await import("../../../webview-ui/src/context/provider")
const { ServerContext } = await import("../../../webview-ui/src/context/server")
const { SessionContext } = await import("../../../webview-ui/src/context/session")
const { default: AgentBehaviourTab } = await import("../../../webview-ui/src/components/settings/AgentBehaviourTab")
const { default: CheckpointsTab } = await import("../../../webview-ui/src/components/settings/CheckpointsTab")
const { default: ContextTab } = await import("../../../webview-ui/src/components/settings/ContextTab")
const { default: ExperimentalTab } = await import("../../../webview-ui/src/components/settings/ExperimentalTab")
const { default: ModelsTab } = await import("../../../webview-ui/src/components/settings/ModelsTab")
const { default: McpEditView } = await import("../../../webview-ui/src/components/settings/McpEditView")
const { default: WorkflowsTab } = await import("../../../webview-ui/src/components/settings/agent-behaviour/WorkflowsTab")
const { default: ModeEditView } = await import("../../../webview-ui/src/components/settings/ModeEditView")
const { default: ProvidersTab } = await import("../../../webview-ui/src/components/settings/ProvidersTab")
const { post } = await import("../../../webview-ui/src/utils/webview-message")

const VARIANTES: Record<string, Record<string, object>> = {
  un: { low: {}, high: {}, max: {} },
  deux: { low: {}, high: {} },
}
const language = { locale: () => "fr", setLocale: () => {}, userOverride: () => "", t: (cle: string) => cle }
const provider = {
  findModel: (choix: { modelID: string } | null) => choix && { variants: VARIANTES[choix.modelID] },
  authStates: () => ({}),
  authMethods: () => ({}),
  connected: () => [],
  failures: () => [],
  loadFailed: () => false,
  providers: () => Object.fromEntries(["a", "b", "c"].map((id) => [id, { id, name: id, models: {} }])),
}
const agents = () => [{ name: "relecteur", mode: "all", native: false, permission: [] }]
const session = {
  agents,
  allAgents: agents,
  skills: () => [],
  mcpBundles: () => [],
  refreshMcpBundles: () => {},
  mcpStatus: () => ({ s: { status: "connected" } }),
  mcpAuth: () => ({ busy: [] }),
  mcpRemoving: () => [],
  mcpLoading: () => undefined,
  connectMcp: () => {},
  disconnectMcp: () => {},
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

/** Ouvre une page des Réglages, comme le moteur l'envoie : la configuration mêlée, et ce que l'utilisateur a écrit. */
async function ouvrir(
  Page: () => unknown,
  utilisateur: Config,
  projet: Config,
  siens?: Config,
  { collections, melee }: { collections?: ConfigCollections; melee?: Config } = {},
) {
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
                  <ServerContext.Provider value={{ goToLogin: () => {} } as never}>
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
    config: { ...(melee ?? deepMerge(utilisateur, projet)), ...(siens ? { siens } : {}) },
    globalConfig: utilisateur,
    mergedGlobalConfig: utilisateur,
    projectConfig: projet,
    workspaceConfig: projet,
    collections,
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
    ecrire: async (element: HTMLInputElement, valeur: string) => {
      element.value = valeur
      element.dispatchEvent(new window.Event("input", { bubbles: true }) as never)
      await settle()
    },
    /** Le dernier bouton de la ligne d'une liste : celui qui la retire. */
    retirer: async (texte: string) => {
      const ligne = [...racine.querySelectorAll("span")].find((un) => un.textContent === texte)?.parentElement
      const bouton = [...(ligne?.querySelectorAll("button") ?? [])].at(-1)
      assert(bouton, `absent de la liste : ${texte}`)
      bouton.click()
      await settle()
    },
    bouton: (texte: string) => {
      const bouton = [...racine.querySelectorAll("button")].find((un) => un.textContent === texte)
      assert(bouton, `aucun bouton : ${texte}`)
      return bouton
    },
    choisir: async (selecteur: string, valeur: string) => {
      const bouton = trouver(selecteur)
      bouton.value = valeur
      bouton.click()
      await settle()
    },
    /** Enregistre, et rend ce qui part : ce qui s'écrit, et ce qui s'efface, chez l'utilisateur et dans le projet. */
    enregistrer: async () => {
      prise.config!.saveConfig()
      await settle()
      const parti = sent.filter((message) => message.type === "updateConfig").at(-1)
      assert(parti?.type === "updateConfig", "rien n'est parti vers le moteur")
      return {
        ecrit: parti.config,
        efface: parti.globalUnset,
        projet: parti.projectConfig,
        effaceProjet: parti.projectUnset,
      }
    },
  }
}

/** Masque « relecteur » sur sa page, et rend ce qui s'efface chez l'utilisateur. */
async function masquer(utilisateur: string, projet: string) {
  const siens: Config = { default_agent: utilisateur, agent: { relecteur: { model: "a/un" } } }
  const Page = () => <ModeEditView name="relecteur" onBack={() => {}} onRemove={() => {}} />
  const page = await ouvrir(Page, siens, { default_agent: projet }, siens)
  for (const nom of ["hidden", "disable"]) page.ligne(`settings.agentBehaviour.${nom}.title`).click()
  await settle()
  const { ecrit, efface } = await page.enregistrer()
  assert.deepEqual(ecrit, { agent: { relecteur: { model: "a/un", hidden: true, disable: true } } })
  return efface
}

/** Le serveur `s`, tel que le projet l'a écrit : ni dans le fichier que l'écran modifie, ni chez l'utilisateur. */
const SERVEUR: McpConfig = { type: "local", command: ["prog", "a"], environment: { UN: "1", DEUX: "2" } }

/** La page d'un serveur du projet. L'utilisateur l'a seulement éteint : le moteur le lui montre éteint. */
const ouvrirServeur = (projet: Config = {}) =>
  ouvrir(
    () => <McpEditView name="s" onBack={() => {}} onRemove={() => {}} />,
    { mcp: { s: { enabled: false } } },
    projet,
    undefined,
    {
      melee: { mcp: { s: { ...SERVEUR, enabled: false } } },
      collections: { mcp: [{ key: "s", source: "project", local: SERVEUR }] },
    },
  )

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
} else if (cas === "conservation") {
  // Le moteur écarte la politique d'un projet : les 90 jours viennent d'une autre place de l'utilisateur (`~/.kilo`).
  const page = await ouvrir(CheckpointsTab, { retention: { enabled: true } }, { retention: { maxAgeDays: 90 } })
  assert.equal(page.ligne("settings.autoCleanup.defaultRetention.title").value, "90", "la durée qui s'applique se voit")
  page.ligne("settings.autoCleanup.enable.title").click()
  await settle()
  assert.deepEqual((await page.enregistrer()).ecrit, { retention: { enabled: false } })
} else if (cas === "conservation-duree") {
  const page = await ouvrir(CheckpointsTab, { retention: { maxAgeDays: 60 } }, { retention: { enabled: true } })
  await page.ecrire(page.ligne("settings.autoCleanup.defaultRetention.title"), "45")
  assert.deepEqual((await page.enregistrer()).ecrit, { retention: { maxAgeDays: 45 } })
} else if (cas === "contexte") {
  const page = await ouvrir(
    ContextTab,
    { compaction: { prune: true }, watcher: { ignore: ["a/moi", "b/moi"] } },
    { compaction: { auto: false, prune: false }, watcher: { ignore: ["au/projet"] } },
  )
  assert.equal(page.ligne("settings.context.autoCompaction.title").checked, false, "ce qui s'applique se voit")
  assert(!page.racine.textContent!.includes("au/projet"), "la liste modifiée est celle de l'utilisateur")
  page.ligne("settings.context.autoCompaction.title").click()
  await page.ecrire(page.ligne("settings.context.compactionLimit.title"), "70")
  await page.retirer("a/moi")
  assert.deepEqual((await page.enregistrer()).ecrit, {
    compaction: { auto: true, threshold_percent: 70 },
    watcher: { ignore: ["b/moi"] },
  })
} else if (cas === "contexte-elagage") {
  const page = await ouvrir(ContextTab, { compaction: { threshold_percent: 60 } }, { compaction: { auto: false } })
  page.ligne("settings.context.prune.title").click()
  await page.ecrire(page.ligne("settings.context.compactionLimit.title"), "")
  const { ecrit, efface } = await page.enregistrer()
  assert.deepEqual(ecrit, { compaction: { prune: false } })
  assert.deepEqual(efface, [["compaction", "threshold_percent"]])
} else if (cas === "consignes") {
  const page = await ouvrir(
    () => <AgentBehaviourTab subtab="rules" />,
    { instructions: ["a/moi.md", "b/moi.md"] },
    { instructions: ["au/projet.md"] },
  )
  assert(!page.racine.textContent!.includes("au/projet.md"), "la liste modifiée est celle de l'utilisateur")
  await page.ecrire(page.trouver('input[placeholder="e.g. ./INSTRUCTIONS.md"]'), "c/moi.md")
  page.bouton("common.add").click()
  await settle()
  await page.retirer("a/moi.md")
  assert.deepEqual((await page.enregistrer()).ecrit, { instructions: ["b/moi.md", "c/moi.md"] })
} else if (cas === "fournisseurs") {
  const page = await ouvrir(ProvidersTab, { disabled_providers: ["a", "b"] }, { disabled_providers: ["c"] })
  page.bouton("settings.providers.disabled").click()
  await settle()
  const rendre = [...page.racine.querySelectorAll("button")].filter(
    (un) => un.textContent === "settings.providers.disabled.enable",
  )
  assert.equal(rendre.length, 2, "la liste modifiée est celle de l'utilisateur")
  rendre[0]!.click()
  await settle()
  assert.deepEqual((await page.enregistrer()).ecrit, { disabled_providers: ["b"] })
} else if (cas === "agent-de-depart") {
  assert.deepEqual(await masquer("code", "relecteur"), [], "l'agent de départ de l'utilisateur reste")
} else if (cas === "agent-de-depart-sien") {
  assert.deepEqual(await masquer("relecteur", "code"), [["default_agent"]], "le sien, masqué, ne peut plus servir")
} else if (cas === "serveur-projet") {
  const page = await ouvrirServeur()
  await page.ecrire(page.trouver('input[placeholder="KEY"]'), "TROIS")
  await page.ecrire(page.trouver('input[placeholder="value"]'), "3")
  page.bouton("common.add").click()
  await settle()
  const parti = await page.enregistrer()
  assert.deepEqual([parti.ecrit, parti.efface], [{}, []], "rien ne part chez l'utilisateur")
  assert.deepEqual(parti.projet, { mcp: { s: { environment: { TROIS: "3" } } } }, "seule la modification part")
  assert.deepEqual(parti.effaceProjet, [])
} else if (cas === "serveur-projet-retrait") {
  // Le fichier que l'écran modifie d'ordinaire ne porte qu'un morceau : le reste vient de ce que le moteur en dit.
  const page = await ouvrirServeur({ mcp: { s: { timeout: 9 } } })
  await page.retirer("UN=1")
  assert(!page.racine.textContent!.includes("UN=1"), "le retrait se voit avant d'enregistrer")
  assert(page.racine.textContent!.includes("DEUX=2"), "l'autre variable reste")
  const parti = await page.enregistrer()
  assert.deepEqual([parti.ecrit, parti.efface], [{}, []], "rien ne part chez l'utilisateur")
  assert.deepEqual(parti.projet, { mcp: { s: { environment: {} } } })
  assert.deepEqual(parti.effaceProjet, [["mcp", "s", "environment", "UN"]])
} else if (cas === "serveur-jeton") {
  // Le moteur envoie le texte écrit (`local`) à côté de la configuration, où les références sont déjà remplacées.
  const ecrit: McpConfig = { ...SERVEUR, command: ["prog", "{file:./jeton}"], environment: { JETON: "{file:./jeton}" } }
  const lu: McpConfig = { ...SERVEUR, command: ["prog", "resolu"], environment: { JETON: "resolu" } }
  for (const source of ["project", "global", "system"] as const) {
    const du = source === "project" ? { local: ecrit } : { global: ecrit }
    const page = await ouvrir(
      () => <McpEditView name="s" onBack={() => {}} onRemove={() => {}} />,
      {},
      {},
      undefined,
      { melee: { mcp: { s: lu } }, collections: { mcp: [{ key: "s", source, ...du }] } },
    )
    assert(!page.racine.textContent!.includes("resolu"), "le jeton ne se montre pas")
    assert(page.racine.textContent!.includes("JETON={file:./jeton}"), "la référence se montre")
    await page.ecrire(page.trouver("input"), "autre")
    const parti = await page.enregistrer()
    const attendu = { mcp: { s: { command: ["autre", "{file:./jeton}"] } } }
    assert.deepEqual([parti.ecrit, parti.projet], source === "project" ? [{}, attendu] : [attendu, {}])
    page.racine.remove()
  }
} else if (cas === "serveur-sien") {
  // Écrit avec `env`, l'autre nom que Kilo accepte : le moteur l'envoie sous un seul nom.
  const { environment, ...reste } = SERVEUR
  const sien = { ...reste, env: environment }
  const page = await ouvrir(
    () => <McpEditView name="s" onBack={() => {}} onRemove={() => {}} />,
    { mcp: { s: sien } },
    {},
    undefined,
    { collections: { mcp: [{ key: "s", source: "global", global: SERVEUR }] } },
  )
  await page.retirer("UN=1")
  assert(!page.racine.textContent!.includes("UN=1"), "le retrait se voit avant d'enregistrer")
  const parti = await page.enregistrer()
  assert.deepEqual(parti.ecrit, { mcp: { s: { environment: {} } } })
  assert.deepEqual(parti.efface, [["mcp", "s", "environment", "UN"]])
  assert.deepEqual([parti.projet, parti.effaceProjet], [{}, []], "rien ne part dans le projet")
} else if (cas === "serveur-allume") {
  const eteindre = async (utilisateur: Config) => {
    const page = await ouvrir(() => <AgentBehaviourTab subtab="mcpServers" />, utilisateur, {}, undefined, {
      melee: { mcp: { s: SERVEUR } },
      collections: { mcp: [{ key: "s", source: "project", local: SERVEUR }] },
    })
    page.trouver("input").click()
    await settle()
    const { ecrit, projet } = await page.enregistrer()
    return { ecrit, projet }
  }
  const eteint = { mcp: { s: { enabled: false } } }
  assert.deepEqual(await eteindre({}), { ecrit: {}, projet: eteint })
  // Celui de l'utilisateur l'emporte sur celui du projet : c'est lui qui change.
  assert.deepEqual(await eteindre({ mcp: { s: { enabled: true } } }), { ecrit: eteint, projet: {} })
} else if (cas === "commande") {
  const choisir = async (utilisateur: Config) => {
    const page = await ouvrir(WorkflowsTab, utilisateur, {
      command: { relire: { template: "Relis.", model: "a/un", variant: "max" } },
    })
    page.trouver("button").click()
    await settle()
    await page.choisir('[data-modele="relire settings.agentBehaviour.workflows.model"]', "a/deux")
    const { ecrit, efface } = await page.enregistrer()
    return { ecrit, efface }
  }
  assert.deepEqual(await choisir({}), { ecrit: { command: { relire: { model: "a/deux" } } }, efface: [] })
  // La sienne, que le nouveau modèle ne connaît pas, suit comme avant.
  assert.deepEqual(await choisir({ command: { relire: { variant: "max" } } }), {
    ecrit: { command: { relire: { model: "a/deux", variant: "high" } } },
    efface: [],
  })
} else assert.fail(`cas inconnu : ${cas}`)

process.exit(0)
