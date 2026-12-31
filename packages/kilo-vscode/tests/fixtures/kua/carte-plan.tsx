// kua_change: fichier propre à Kua (« le plan dans la conversation »). La vraie carte du plan sous happy-dom, avec le vrai
// Markdown : ce qu'elle demande, ce qu'elle montre, le repli, la mise à jour et le fichier absent.
import assert from "node:assert/strict"
import { Window } from "happy-dom"

const win = new Window({ url: "http://localhost" })
// DOMPurify appelle le lecteur de nom de Node ; happy-dom le laisse vide dans les sous-classes.
const nom = Object.getOwnPropertyDescriptor(win.Node.prototype, "nodeName")!
Object.defineProperty(win.Node.prototype, "nodeName", {
  ...nom,
  get() {
    if (this instanceof win.Element) return this.tagName
    if (this instanceof win.Text) return "#text"
    return nom.get!.call(this)
  },
})

// happy-dom ne met rien en page : la hauteur du plan est dite par l'essai.
let hauteur = 0
Object.defineProperty(win.HTMLElement.prototype, "offsetHeight", {
  configurable: true,
  get(this: { getAttribute: (nom: string) => string | null }) {
    return this.getAttribute("data-kua") === "plan-corps" ? hauteur : 0
  },
})
const mesures: (() => void)[] = []
class Observateur {
  constructor(private readonly prevenir: () => void) {}
  observe(cible: { getAttribute: (nom: string) => string | null }) {
    if (cible.getAttribute("data-kua") === "plan-corps") mesures.push(this.prevenir)
  }
  unobserve() {}
  disconnect() {}
}

Object.assign(globalThis, {
  window: win,
  document: win.document,
  customElements: win.customElements,
  navigator: win.navigator,
  Node: win.Node,
  NodeFilter: win.NodeFilter,
  Element: win.Element,
  HTMLElement: win.HTMLElement,
  HTMLAnchorElement: win.HTMLAnchorElement,
  HTMLButtonElement: win.HTMLButtonElement,
  HTMLDivElement: win.HTMLDivElement,
  HTMLPreElement: win.HTMLPreElement,
  SVGElement: win.SVGElement,
  MutationObserver: win.MutationObserver,
  ResizeObserver: Observateur,
  CustomEvent: win.CustomEvent,
  Event: win.Event,
  MouseEvent: win.MouseEvent,
  requestAnimationFrame: win.requestAnimationFrame.bind(win),
  cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
  getComputedStyle: win.getComputedStyle.bind(win),
  Worker: class {
    constructor() {
      throw new Error("Pas de worker dans cet essai")
    }
  },
})

const { render } = await import("solid-js/web")
const { I18nProvider } = await import("@kilocode/kilo-ui/context")
const { MarkedProvider } = await import("@kilocode/kilo-ui/context/marked")
const { DataProvider } = await import("@opencode-ai/ui/context/data")
const { DialogProvider } = await import("@opencode-ai/ui/context/dialog")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { PlanAffiche } = await import("../../../webview-ui/src/kua/plan")
const { dire, envois } = await import("./doublure-vscode")

const data = { session: [], session_status: {}, session_diff: {}, message: {}, part: {} }
const chemin = ".kilo/plans/plan.md"

const root = document.createElement("div")
document.body.append(root)
const dispose = render(
  () => (
    <I18nProvider value={{ locale: () => "fr", t: (cle: string) => cle, plural: (cle: string) => cle }}>
      <DataProvider data={data} directory="/projet">
        <DialogProvider>
          <MarkedProvider>
            {/* as never : la carte ne lit que la langue. */}
            <LanguageContext.Provider value={{ locale: () => "fr", t: (cle: string) => cle } as never}>
              <PlanAffiche chemin={chemin} sessionID="s1" />
            </LanguageContext.Provider>
          </MarkedProvider>
        </DialogProvider>
      </DataProvider>
    </I18nProvider>
  ),
  root,
)

const trouver = (kua: string) => root.querySelector<HTMLElement>(`[data-kua="${kua}"]`)
const recevoir = (texte: string | null, autre = chemin) =>
  dire({ type: "kuaPlan", chemin: autre, sessionID: "s1", texte })
const attendre = async (fait: () => boolean) => {
  for (let essai = 0; essai < 400 && !fait(); essai++) await new Promise((fini) => setTimeout(fini, 25))
  assert.ok(fait(), root.innerHTML)
}

assert.deepEqual(envois, [{ type: "kuaPlanSuivre", chemin, sessionID: "s1" }])
assert.equal(trouver("plan-absent"), null, "rien n'est annoncé avant la réponse")

recevoir("## Étapes\n\n1. Bouton vert <script>window.pwned = 1</script>")
await attendre(() => !!trouver("plan-corps")?.querySelector("h2"))
assert.ok(trouver("plan-corps")?.textContent?.includes("<script>window.pwned = 1</script>"), root.innerHTML)
assert.equal(root.querySelector("script"), null)
assert.equal(trouver("plan-plier"), null, "un plan court n'a pas de bouton de repli")

hauteur = 2000
mesures.forEach((mesure) => mesure())
assert.equal(trouver("plan-plier")?.textContent, "Tout afficher")
assert.equal(trouver("plan-cadre")?.getAttribute("data-replie"), "true")
trouver("plan-plier")!.click()
assert.equal(trouver("plan-plier")?.textContent, "Replier")
assert.equal(trouver("plan-cadre")?.getAttribute("data-replie"), "false")

assert.equal(trouver("plan-modifier")?.textContent, "Modifier")
trouver("plan-modifier")!.click()
assert.deepEqual(envois.at(-1), { type: "kuaPlanModifier", chemin, sessionID: "s1" })

recevoir("Version d'un autre plan", "autre.md")
recevoir("Version enregistrée")
await attendre(() => !!trouver("plan-corps")?.textContent?.includes("Version enregistrée"))
assert.ok(!root.textContent?.includes("Version d'un autre plan"))

recevoir(null)
assert.equal(trouver("plan-absent")?.textContent, "Le plan ne peut pas s'afficher ici : ouvre-le avec le lien.")
assert.equal(trouver("plan-corps"), null)

dispose()
await win.happyDOM.close()
