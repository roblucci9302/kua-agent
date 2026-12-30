// kua_change: fichier propre à Kua. Le vrai bouton des modes, sous happy-dom : au démarrage, son raccourci arrive après
// l'écran. Le menu déjà ouvert doit rester ouvert. Son contenu ne se dessine pas dans cette page simulée : ce qui se juge
// est le bouton, le même et toujours déclaré ouvert ; le choix d'un mode se joue à l'écran (`agent-mode-question`).
import assert from "node:assert/strict"
import { Window } from "happy-dom"

const window = new Window({ url: "http://localhost" })
Object.defineProperty(window.document, "hasFocus", { value: () => true })
Object.assign(globalThis, {
  window,
  document: window.document,
  navigator: window.navigator,
  localStorage: window.localStorage,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  SVGElement: window.SVGElement,
  MutationObserver: window.MutationObserver,
  IntersectionObserver: window.IntersectionObserver,
  ResizeObserver: window.ResizeObserver,
  CustomEvent: window.CustomEvent,
  customElements: window.customElements,
  Event: window.Event,
  FocusEvent: window.FocusEvent,
  InputEvent: window.InputEvent,
  KeyboardEvent: window.KeyboardEvent,
  MouseEvent: window.MouseEvent,
  PointerEvent: window.PointerEvent,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  getComputedStyle: window.getComputedStyle.bind(window),
})

const { createSignal } = await import("solid-js")
const { render } = await import("solid-js/web")
const { SessionContext } = await import("../../../webview-ui/src/context/session")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { ModeSwitcher, ModeSwitcherBase } = await import("../../../webview-ui/src/components/shared/ModeSwitcher")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")
const { ORIGINES } = await import("../../../webview-ui/src/kua/agents-fournis")

// Argument « textes » : ce que le menu dit de chaque mode, dessiné sur place (`portal={false}`).
if (process.argv.includes("textes")) {
  const agents = [
    { name: "code", description: ORIGINES.code, native: true, mode: "primary" as const },
    { name: "ask", description: ORIGINES.ask, native: true, mode: "primary" as const },
    { name: "relecteur", description: "Reads my code.", mode: "primary" as const },
  ]
  const hote = document.createElement("div")
  document.body.append(hote)
  const francais = { locale: () => "fr", t: (cle: string) => texteKua("fr", cle) ?? cle }
  render(
    () => (
      // as never : le menu ne lit que la traduction.
      <LanguageContext.Provider value={francais as never}>
        <ModeSwitcherBase agents={agents} value="code" onSelect={() => {}} portal={false} />
      </LanguageContext.Provider>
    ),
    hote,
  )
  hote.querySelector("button")?.click()
  await window.happyDOM.waitUntilComplete()
  const dits = [...hote.querySelectorAll(".mode-switcher-item-desc")].map((ligne) => ligne.textContent)
  const attendus = ["code", "ask"].map((nom) => texteKua("fr", `kua.agent.${nom}.description`))
  assert(attendus.every((texte) => texte && !Object.values(ORIGINES).includes(texte)), "les textes français existent")
  assert.deepEqual(dits, [...attendus, "Reads my code."], hote.innerHTML)
  process.exit(0)
}

const session = {
  agents: () => [{ name: "code" }, { name: "ask" }, { name: "plan" }],
  selectedAgent: () => "code",
  selectAgent: () => {},
}
const language = { locale: () => "fr", t: (cle: string) => cle }
const [touche, setTouche] = createSignal("")
const racine = document.createElement("div")
document.body.append(racine)
const retirer = render(
  () => (
    // as never : le bouton ne lit que ces quelques valeurs de chaque contexte.
    <SessionContext.Provider value={session as never}>
      <LanguageContext.Provider value={language as never}>
        <ModeSwitcher hint={touche() ? { title: "Mode suivant", keybind: touche() } : undefined} />
      </LanguageContext.Provider>
    </SessionContext.Provider>
  ),
  racine,
)
const ouvert = () => racine.querySelector("button")?.getAttribute("aria-expanded")

const bouton = racine.querySelector("button")
assert(bouton, "le bouton paraît")
bouton.click()
await window.happyDOM.waitUntilComplete()
assert.equal(ouvert(), "true", "le menu s'ouvre")

for (const raccourci of ["⌘.", "", "⌘M"]) {
  setTouche(raccourci)
  await window.happyDOM.waitUntilComplete()
  assert.equal(racine.querySelector("button"), bouton, `raccourci « ${raccourci} » : le même bouton`)
  assert.equal(ouvert(), "true", `raccourci « ${raccourci} » : son menu reste ouvert`)
}
bouton.click()
await window.happyDOM.waitUntilComplete()
assert.equal(ouvert(), "false", "un second clic le ferme")
retirer()
process.exit(0)
