// kua_change: fichier propre à Kua (« le tutoiement »). La vraie carte de commande, sous happy-dom, avec les textes de
// Kua : le « (no output) » du moteur, lu aussi par le modèle, n'est traduit qu'à l'affichage.
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { AssistantMessage, ToolPart } from "@kilocode/sdk/v2"

const win = new Window({ url: "http://localhost" })
Object.assign(globalThis, {
  window: win,
  document: win.document,
  customElements: win.customElements,
  navigator: win.navigator,
  Node: win.Node,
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
})

// Les modules de la vue lisent `window` à l'import : ils se chargent après l'installation de happy-dom.
const { render } = await import("solid-js/web")
const { Part } = await import("@kilocode/kilo-ui/message-part")
const { I18nProvider } = await import("@kilocode/kilo-ui/context")
const { DataProvider } = await import("@opencode-ai/ui/context/data")
const { DialogProvider } = await import("@opencode-ai/ui/context/dialog")
const { FileComponentProvider } = await import("@kilocode/kilo-ui/context/file")
const { File } = await import("@kilocode/kilo-ui/file")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")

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

async function sortie(langue: string, output: string): Promise<string> {
  const part: ToolPart = {
    id: `part-${langue}-${output.length}`,
    sessionID: message.sessionID,
    messageID: message.id,
    type: "tool",
    tool: "bash",
    callID: `call-${langue}-${output.length}`,
    state: {
      status: "completed",
      input: { command: "true" },
      metadata: {},
      output,
      title: "bash",
      time: { start: 1, end: 2 },
    },
  }
  const t = (cle: string) => texteKua(langue, cle) ?? cle
  const root = document.createElement("div")
  document.body.append(root)
  const dispose = render(
    () => (
      <I18nProvider value={{ locale: () => langue, t, plural: (cle: string) => cle }}>
        <DataProvider data={data} directory="/project">
          <FileComponentProvider component={File}>
            <DialogProvider>
              <Part part={part} message={message} defaultOpen={true} />
            </DialogProvider>
          </FileComponentProvider>
        </DataProvider>
      </I18nProvider>
    ),
    root,
  )
  const lire = () =>
    root.querySelector('[data-kind="output"] [data-slot="bash-section-code"]')?.textContent?.trim() ?? ""
  for (let essai = 0; essai < 200 && !lire(); essai++) await new Promise((fini) => setTimeout(fini, 25))
  const lu = lire()
  dispose()
  root.remove()
  return lu
}

assert.equal(await sortie("fr", "(no output)"), "(aucune sortie)")
assert.equal(await sortie("en", "(no output)"), "(no output)")
assert.equal(
  await sortie("fr", "(no output)\n\n<shell_metadata>\nUser aborted the command\n</shell_metadata>"),
  "(aucune sortie)\n\n<shell_metadata>\nUser aborted the command\n</shell_metadata>",
)
// Une commande qui écrit ces mots garde sa sortie.
assert.equal(await sortie("fr", "echo (no output)"), "echo (no output)")
process.exit(0)
