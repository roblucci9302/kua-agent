// kua_change: fichier propre à Kua (« les balises dans le texte »). Les vraies parties « texte » et « réflexion » de
// l'agent, et le Markdown d'un commentaire, sous happy-dom, avec le vrai nettoyage.
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { AssistantMessage, Part as PartType } from "@kilocode/sdk/v2"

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
  ResizeObserver: win.ResizeObserver,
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
const { Part } = await import("@kilocode/kilo-ui/message-part")
const { Markdown } = await import("@kilocode/kilo-ui/markdown")
const { I18nProvider } = await import("@kilocode/kilo-ui/context")
const { MarkedProvider } = await import("@kilocode/kilo-ui/context/marked")
const { DataProvider } = await import("@opencode-ai/ui/context/data")
const { DialogProvider } = await import("@opencode-ai/ui/context/dialog")

const texte = 'Ajoute <p role="alert">ici</p> puis <script>window.pwned = 1</script> et <kbd>Ctrl</kbd>'
const message: AssistantMessage = {
  id: "assistant",
  sessionID: "session",
  role: "assistant",
  parentID: "prompt",
  modelID: "fixture",
  providerID: "fixture",
  mode: "code",
  agent: "code",
  path: { cwd: "/project", root: "/project" },
  time: { created: 1, completed: 2 },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
}
const data = { session: [], session_status: {}, session_diff: {}, message: {}, part: {} }
const base = { sessionID: message.sessionID, messageID: message.id, time: { start: 1, end: 2 } }
const parties: PartType[] = [
  { ...base, id: "texte", type: "text", text: texte },
  { ...base, id: "reflexion", type: "reasoning", text: texte },
]

const root = document.createElement("div")
document.body.append(root)
const dispose = render(
  () => (
    <I18nProvider value={{ locale: () => "fr", t: (cle: string) => cle, plural: (cle: string) => cle }}>
      <DataProvider data={data} directory="/project">
        <DialogProvider>
          <MarkedProvider>
            {parties.map((part) => (
              <section id={part.id}>
                <Part part={part} message={message} />
              </section>
            ))}
            {/* Le même texte, sans clé, comme un commentaire de demande de fusion. */}
            <section id="commentaire">
              <Markdown text={texte} />
            </section>
          </MarkedProvider>
        </DialogProvider>
      </DataProvider>
    </I18nProvider>
  ),
  root,
)

// Le premier rendu montre le texte brut : seuls les blocs qui l'ont remplacé comptent.
const bloc = (id: string) =>
  root.querySelector(`#${id} [data-markdown-block]:not([data-markdown-key="initial"])`) ?? undefined
const ids = ["texte", "reflexion", "commentaire"]
for (let essai = 0; essai < 200 && !ids.every(bloc); essai++) await new Promise((fini) => setTimeout(fini, 25))
assert.ok(ids.every(bloc), root.innerHTML)

for (const id of ["texte", "reflexion"]) {
  const lu = bloc(id)!
  assert.ok(lu.textContent?.includes('<p role="alert">ici</p>'), `${id} : ${lu.innerHTML}`)
  assert.ok(lu.textContent?.includes("<script>window.pwned = 1</script>"), `${id} : ${lu.innerHTML}`)
  assert.equal(lu.querySelector('p[role="alert"], script'), null, lu.innerHTML)
  assert.equal(lu.querySelector("kbd")?.textContent, "Ctrl", lu.innerHTML)
}
const commentaire = bloc("commentaire")!
assert.ok(commentaire.querySelector('p[role="alert"]'), commentaire.innerHTML)
assert.equal(commentaire.querySelector("script"), null, commentaire.innerHTML)
assert.equal((win as { pwned?: number }).pwned, undefined)
dispose()
process.exit(0)
