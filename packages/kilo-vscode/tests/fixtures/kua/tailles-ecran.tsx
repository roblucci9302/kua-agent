// kua_change: fichier propre à Kua. La vraie vue du navigateur, sous happy-dom. Argument « bouton » : le bouton du menu
// a son nom, s'éteint sans page et marque le choix. Argument « flux » : la taille envoyée à Chrome suit le choix.
import assert from "node:assert/strict"
import { Window } from "happy-dom"

const window = new Window({ url: "http://localhost" })
const VOLET = { width: 400, height: 500 }
const boite = (width: number, height: number) =>
  ({ left: 0, top: 0, width, height, right: width, bottom: height }) as DOMRect

// happy-dom ne met rien en page : le volet mesure VOLET, et l'hôte du flux remplit son cadre (ou le volet sans cadre).
window.HTMLElement.prototype.getBoundingClientRect = function () {
  const cadre = this.classList.contains("am-browser-stream") ? this.parentElement : null
  const largeur = Number.parseFloat(cadre?.style.width ?? "")
  const hauteur = Number.parseFloat(cadre?.style.height ?? "")
  return boite(Number.isFinite(largeur) ? largeur : VOLET.width, Number.isFinite(hauteur) ? hauteur : VOLET.height)
}
Object.assign(globalThis, {
  window,
  document: window.document,
  navigator: window.navigator,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  MutationObserver: window.MutationObserver,
  CustomEvent: window.CustomEvent,
  customElements: window.customElements,
  Event: window.Event,
  FocusEvent: window.FocusEvent,
  KeyboardEvent: window.KeyboardEvent,
  MouseEvent: window.MouseEvent,
  PointerEvent: window.PointerEvent,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  IntersectionObserver: class {
    constructor(private readonly notify: IntersectionObserverCallback) {}
    observe(target: Element) {
      const entry = { target, isIntersecting: true, intersectionRect: boite(VOLET.width, VOLET.height) }
      // as : seuls ces trois champs de l'entrée et de l'observateur sont lus.
      this.notify([entry as IntersectionObserverEntry], this as unknown as IntersectionObserver)
    }
    disconnect() {}
  },
})

const { createSignal } = await import("solid-js")
const { render } = await import("solid-js/web")
const { CadreEcran, MenuTailles } = await import("../../../webview-ui/src/kua/ecran-taille")
const { StreamViewport } = await import("../../../webview-ui/browser/StreamViewport")
const { tailleDe } = await import("../../../webview-ui/src/kua/tailles-ecran")
import type { NomTaille } from "../../../webview-ui/src/kua/tailles-ecran"
import type { BrowserCommand } from "../../../webview-ui/browser/types"

const racine = document.createElement("div")
document.body.append(racine)
const [choix, choisir] = createSignal<NomTaille | undefined>()

/** Attend un fait (la publication d'une taille peut être retenue un instant par la vue), jamais une durée fixe. */
async function attendre(fait: () => boolean, quoi: () => string) {
  const fin = Date.now() + 5000
  while (!fait()) {
    assert(Date.now() < fin, quoi())
    await new Promise((suite) => setTimeout(suite, 10))
  }
}

// Le menu ne s'ouvre pas sous happy-dom : ouverture, choix et coche se jugent à l'écran (kua/ecran/quotidien-14.mjs).
if (process.argv.includes("bouton")) {
  const [eteint, eteindre] = createSignal(true)
  const retirer = render(() => <MenuTailles choix={choix()} choisir={choisir} langue="fr" disabled={eteint()} />, racine)
  const bouton = racine.querySelector("button")
  assert(bouton, racine.innerHTML)
  assert.equal(bouton.getAttribute("aria-label"), "Taille de la page")
  assert.equal(bouton.disabled, true, "sans page, rien à choisir")
  eteindre(false)
  assert.equal(bouton.disabled, false)
  const marque = bouton.getAttribute("data-variant")
  choisir("telephone")
  assert.notEqual(bouton.getAttribute("data-variant"), marque, "le bouton est marqué")
  choisir(undefined)
  assert.equal(bouton.getAttribute("data-variant"), marque)
  retirer()
  process.exit(0)
}

const envoyes: BrowserCommand[] = []
const scope = { sessionId: "tailles" }
const volet = document.createElement("div")
racine.append(volet)
const retirer = render(
  () => (
    <CadreEcran taille={tailleDe(choix())}>
      <StreamViewport
        scope={() => scope}
        state={() => ({ scope, browserId: "b", navigation: 0, status: "ready", errors: 0 })}
        taille={() => tailleDe(choix())}
        label="Aperçu"
        transport={{ send: (commande) => envoyes.push(commande), subscribe: () => () => undefined }}
      />
    </CadreEcran>
  ),
  volet,
)
const derniere = () => {
  const commande = envoyes.findLast((c) => c.type === "viewport")
  return commande?.type === "viewport" ? commande.viewport : undefined
}
const recoit = (width: number, height: number) =>
  attendre(
    () => derniere()?.width === width && derniere()?.height === height && !!derniere()?.active,
    () => `attendu ${width} × ${height}, reçu ${JSON.stringify(derniere())}`,
  )
await recoit(VOLET.width, VOLET.height)
const cadre = () => volet.firstElementChild as HTMLElement // as : le cadre est le seul enfant du volet
choisir("telephone")
await recoit(390, 844)
assert(Math.abs(Number.parseFloat(cadre().style.height) - VOLET.height) < 0.01, cadre().style.cssText)
assert(Number.parseFloat(cadre().style.width) < 390, "réduit")
choisir("ordinateur")
await recoit(1440, 900)
assert(Math.abs(Number.parseFloat(cadre().style.width) - VOLET.width) < 0.01, cadre().style.cssText)
choisir(undefined)
await recoit(VOLET.width, VOLET.height)
assert.equal(cadre().style.width, "")
retirer()
process.exit(0)
