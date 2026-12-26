// kua_change: fichier propre à Kua (M12b-3b, « les réglages qu'un projet ne change pas »).
// La vraie page « Expérimental » des Réglages sous happy-dom : ses interrupteurs disent ce que fait le moteur, et rien
// n'y propose le contrôle à distance, coupé dans Kua. Un cas par lancement (premier argument).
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
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { ImageModelsContext } = await import("../../../webview-ui/src/context/image-models")
const { default: ExperimentalTab } = await import("../../../webview-ui/src/components/settings/ExperimentalTab")

type Reglages = Record<string, unknown>
/** Comme l'enregistreur du moteur (`kilocode/config/writer.ts`) : un objet vide n'a rien à écrire. */
const ecrire = (avant: Reglages, partie: Reglages): Reglages => {
  const apres = { ...avant }
  for (const [cle, valeur] of Object.entries(partie)) {
    if (typeof valeur !== "object" || valeur === null) apres[cle] = valeur
    else if (Object.keys(valeur).length > 0) apres[cle] = ecrire((avant[cle] || {}) as Reglages, valeur as Reglages)
    else if (cle in avant && typeof avant[cle] !== "object") apres[cle] = valeur
  }
  return apres
}
const [sienne, setSienne] = createSignal<Reglages>({})
const config = {
  config: sienne,
  sienne,
  personnelle: sienne,
  settings: () => ({}),
  updateConfig: (partie: Reglages) => setSienne((avant) => ecrire(avant, partie)),
  applySetting: () => {},
}
const language = { locale: () => "fr", setLocale: () => {}, userOverride: () => "", t: (cle: string) => cle }

const host = document.createElement("div")
document.body.append(host)
const dispose = render(
  () => (
    <VSCodeProvider>
      <ConfigContext.Provider value={config as never}>
        <LanguageContext.Provider value={language as never}>
          <ImageModelsContext.Provider value={{ models: () => [] }}>
            <ExperimentalTab />
          </ImageModelsContext.Provider>
        </LanguageContext.Provider>
      </ConfigContext.Provider>
    </VSCodeProvider>
  ),
  host,
)

const interrupteur = (nom: string) => {
  const champ = host.querySelector(`[data-search-label="settings.experimental.${nom}.title"] input`)
  assert(champ, `interrupteur « ${nom} » absent`)
  return champ as HTMLInputElement
}

const cas = process.argv[2]
if (cas === "interrupteurs") {
  for (const nom of ["formatter", "lsp"]) {
    // Le moteur : `if (!cfg.lsp)`, `if (!cfg.formatter)`. Rien d'écrit, c'est éteint.
    assert.equal(interrupteur(nom).checked, false, `${nom} : rien n'est réglé, le moteur est éteint`)
    for (const [valeur, attendu] of [[false, false], [true, true], [{}, true], [{ outil: {} }, true]] as const) {
      setSienne({ [nom]: valeur })
      assert.equal(interrupteur(nom).checked, attendu, `${nom} : ${JSON.stringify(valeur)}`)
    }
    setSienne({})
    interrupteur(nom).click()
    assert.equal(sienne()[nom], true, `${nom} : un clic allume, et cela s'enregistre`)
    assert.equal(interrupteur(nom).checked, true)
    interrupteur(nom).click()
    assert.equal(sienne()[nom], false, `${nom} : un second clic éteint`)
  }
} else if (cas === "distance") {
  assert(interrupteur("lsp"), "la page est là")
  assert(!host.innerHTML.includes("experimental.remote"), "le contrôle à distance est encore proposé")
  assert(!sent.some((message) => /remote/i.test(message.type)), "la page interroge encore le contrôle à distance")
} else assert.fail(`cas inconnu : ${cas}`)

dispose()
process.exit(0)
