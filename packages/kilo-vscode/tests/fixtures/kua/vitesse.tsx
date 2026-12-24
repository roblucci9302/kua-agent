// kua_change: fichier propre à Kua (M4b-2, « vitesse et panne »).
// La vitesse d'un modèle dans les deux vrais menus : celui du composeur (ModelSelectorBase) et celui à plusieurs modèles
// de l'Agent Manager (MultiModelSelector), sous happy-dom. Un cas par lancement (premier argument).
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

// happy-dom ne mesure rien, et la liste virtuelle du menu n'affiche alors aucune ligne : 300 px pour elle, 30 par ligne.
class Mesures {
  constructor(private readonly dire: (mesures: { target: Element; contentRect: object }[]) => void) {}
  observe(target: Element) {
    const height = target.classList.contains("model-selector-list") ? 300 : 30
    queueMicrotask(() => this.dire([{ target, contentRect: { width: 350, height } }]))
  }
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, { ResizeObserver: Mesures })
Object.assign(window, { ResizeObserver: Mesures })
Object.defineProperty(window.HTMLElement.prototype, "offsetParent", {
  get(this: HTMLElement) {
    return this.parentElement
  },
})

const { render } = await import("solid-js/web")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { ModelSelectorBase } = await import("../../../webview-ui/src/components/shared/ModelSelector")
const { MultiModelSelector } = await import("../../../webview-ui/agent-manager/MultiModelSelector")
const { post } = await import("../../../webview-ui/src/utils/webview-message")

const cas = process.argv[2] ?? ""
const langue = cas === "menu-en" ? "en" : "fr"
const plusieurs = cas === "plusieurs"
const language = { locale: () => langue, setLocale: () => {}, userOverride: () => "", t: (cle: string) => cle }

const host = document.createElement("div")
document.body.append(host)
const dispose = render(
  () => (
    <VSCodeProvider>
      <DialogProvider>
        <ProviderProvider>
          <LanguageContext.Provider value={language as never}>
            {plusieurs ? (
              <MultiModelSelector allocations={new Map()} onChange={() => {}} />
            ) : (
              <ModelSelectorBase value={null} onSelect={() => {}} placement="bottom-start" portal={false} />
            )}
          </LanguageContext.Provider>
        </ProviderProvider>
      </DialogProvider>
    </VSCodeProvider>
  ),
  host,
)

const settle = async () => {
  await new Promise((fin) => setTimeout(fin, 20))
  await window.happyDOM.waitUntilComplete()
}

const modele = (id: string, name: string) => ({ [id]: { id, name } })
/** `autre` : un fournisseur étranger qui porte la même clé de modèle. */
const liste = (vitesses?: Record<string, number>, autre = false) => ({
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: {
    kua: { id: "kua", name: "Kua", models: { ...modele("a/lourd", "Alpha"), ...modele("a/leger", "Bravo") } },
    ...(autre ? { faux: { id: "faux", name: "Faux", models: modele("a/lourd", "Charlie") } } : {}),
  },
  connected: ["kua", "faux"],
  defaults: {},
  defaultSelection: { providerID: "kua", modelID: "a/lourd" },
  authMethods: {},
  authStates: {},
  ...(vitesses ? { vitesses } : {}),
})
const NOM = plusieurs ? ".am-mm-item-name" : ".model-selector-item-name"
const LIGNE = plusieurs ? ".am-mm-item" : ".model-selector-item"

/** Ouvre le menu et rend ses lignes, dans l'ordre : nom, vitesse, phrase dite à un lecteur d'écran. */
async function lignes(message: ReturnType<typeof liste>) {
  post(structuredClone(message))
  await settle()
  if (!plusieurs && !document.querySelector(LIGNE)) {
    host.querySelector("button")!.click()
    await settle()
    assert(document.querySelector(".model-selector-list"), "le menu est ouvert")
  }
  return [...document.querySelectorAll(LIGNE)].flatMap((ligne) => {
    const nom = ligne.querySelector(NOM)
    if (!nom) return []
    const vitesse = ligne.querySelector('[data-kua="vitesse"]')
    if (vitesse) {
      assert(!nom.contains(vitesse), "la vitesse est hors du nom")
      assert(nom.compareDocumentPosition(vitesse) & 4, "la vitesse suit le nom")
      assert.equal(vitesse.getAttribute("role"), "img", "la phrase est lue à la place du signe")
    }
    return [[nom.textContent, vitesse?.textContent ?? null, vitesse?.getAttribute("aria-label") ?? null]]
  })
}
const VITESSES = { "a/lourd": 2.84, "a/leger": 1 }
const FR = [
  ["Alpha", "×2,8", "Consomme ta limite 2,8 fois plus vite que le modèle le plus léger."],
  ["Bravo", "×1", "Le modèle qui consomme le moins ta limite."],
]
const EN = [
  ["Alpha", "×2.8", "Uses your limit 2.8 times faster than the lightest model."],
  ["Bravo", "×1", "The model that uses your limit the least."],
]
const noms = (vues: (string | null)[][]) => vues.map(([nom]) => nom)

const CAS: Record<string, () => Promise<void>> = {
  "menu-fr": async () => assert.deepEqual(await lignes(liste(VITESSES)), FR),
  "menu-en": async () => assert.deepEqual(await lignes(liste(VITESSES)), EN),
  plusieurs: async () => assert.deepEqual(await lignes(liste(VITESSES)), FR),
  absente: async () => {
    const vues = await lignes(liste({ "a/lourd": 3 }, true))
    assert.deepEqual(
      vues.map(([nom, vitesse]) => [nom, vitesse]).sort(),
      [
        ["Alpha", "×3"],
        ["Bravo", null],
        ["Charlie", null],
      ],
    )
    assert.deepEqual((await lignes(liste())).map(([nom, vitesse]) => [nom, vitesse]), [["Alpha", null], ["Bravo", null]])
  },
  ordre: async () => {
    const lourdDabord = await lignes(liste(VITESSES))
    const legerDabord = await lignes(liste({ "a/lourd": 1, "a/leger": 2.84 }))
    assert.deepEqual(noms(lourdDabord), ["Alpha", "Bravo"])
    assert.deepEqual(noms(legerDabord), ["Alpha", "Bravo"])
    assert.deepEqual([lourdDabord[0]?.[1], legerDabord[0]?.[1]], ["×2,8", "×1"], "les vitesses, elles, ont changé")
  },
}

const jouer = CAS[cas]
assert(jouer, "cas inconnu")
try {
  await settle()
  await jouer()
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
