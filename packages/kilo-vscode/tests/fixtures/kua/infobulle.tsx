// kua_change: fichier propre à Kua. La vraie infobulle à raccourci, sous happy-dom : au démarrage, le raccourci arrive après
// l'écran ; ce que l'infobulle entoure (le bouton des modes, avec son menu ouvert) doit rester le même.
import assert from "node:assert/strict"
import { Window } from "happy-dom"

const window = new Window()
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  Event: window.Event,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
})

const { createSignal, onCleanup } = await import("solid-js")
const { render } = await import("solid-js/web")
const { TooltipKeybind } = await import("@kilocode/kilo-ui/tooltip")

let poses = 0
let retraits = 0
function Menu() {
  poses += 1
  const [ouvert, setOuvert] = createSignal(false)
  onCleanup(() => (retraits += 1))
  return <button onClick={() => setOuvert(true)}>{ouvert() ? "ouvert" : "fermé"}</button>
}

const [raccourci, setRaccourci] = createSignal("")
const racine = document.createElement("div")
document.body.append(racine)
const retirer = render(
  () => (
    <TooltipKeybind title="Mode suivant" keybind={raccourci()} inactive={!raccourci()}>
      <Menu />
    </TooltipKeybind>
  ),
  racine,
)
const bouton = racine.querySelector("button")
assert(bouton, "le bouton paraît")
bouton.click()
assert.equal(bouton.textContent, "ouvert")

for (const touche of ["⌘.", "", "⌘M"]) {
  setRaccourci(touche)
  assert.equal(racine.querySelector("button"), bouton, `raccourci « ${touche} » : le même bouton`)
  assert.equal(bouton.textContent, "ouvert", `raccourci « ${touche} » : son menu reste ouvert`)
  // L'infobulle, elle, suit bien le raccourci : elle n'entoure le bouton que s'il y en a un.
  assert.equal(!!racine.querySelector('[data-component="tooltip-trigger"]'), touche !== "")
}
assert.deepEqual([poses, retraits], [1, 0])
retirer()
assert.deepEqual([poses, retraits], [1, 1])
process.exit(0)
