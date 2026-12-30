// kua_change: fichier propre à Kua. La vraie vue d'un message de l'utilisateur, sous happy-dom : trois messages, dont deux
// en attente. Le bouton « Envoyer maintenant » ne paraît que sur le premier en attente ; avec « clic », on vérifie la
// demande envoyée à l'extension.
import assert from "node:assert/strict"
import { Window } from "happy-dom"

const win = new Window({ url: "http://localhost" })
const demandes: unknown[] = []
Object.assign(globalThis, {
  window: win,
  document: win.document,
  customElements: win.customElements,
  navigator: win.navigator,
  localStorage: win.localStorage,
  Node: win.Node,
  Element: win.Element,
  HTMLElement: win.HTMLElement,
  HTMLButtonElement: win.HTMLButtonElement,
  HTMLDivElement: win.HTMLDivElement,
  SVGElement: win.SVGElement,
  MutationObserver: win.MutationObserver,
  ResizeObserver: win.ResizeObserver,
  CustomEvent: win.CustomEvent,
  Event: win.Event,
  MouseEvent: win.MouseEvent,
  requestAnimationFrame: win.requestAnimationFrame.bind(win),
  cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
  getComputedStyle: win.getComputedStyle.bind(win),
  acquireVsCodeApi: () => ({
    postMessage: (message: unknown) => demandes.push(message),
    getState: () => undefined,
    setState: () => {},
  }),
})

const { render } = await import("solid-js/web")
const { I18nProvider } = await import("@kilocode/kilo-ui/context")
const { DataProvider } = await import("@opencode-ai/ui/context/data")
const { DialogProvider } = await import("@opencode-ai/ui/context/dialog")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { VscodeUserMessage } = await import("../../../webview-ui/src/components/chat/VscodeUserMessage")
const { premierEnAttente } = await import("../../../webview-ui/src/kua/envoyer-maintenant")

const data = { session: [], session_status: {}, session_diff: {}, message: {}, part: {} }
const message = (id: string) => ({
  id,
  sessionID: "ses_1",
  role: "user" as const,
  createdAt: new Date(0).toISOString(),
  time: { created: 0 },
})
const enAttente = [{ turn: "msg_2" }, { turn: "msg_3" }]
const francais = { locale: () => "fr", t: (cle: string) => cle }

const racine = document.createElement("div")
document.body.append(racine)
render(
  () => (
    <I18nProvider value={{ locale: () => "fr", t: (cle: string) => cle, plural: (cle: string) => cle }}>
      <DataProvider data={data} directory="/projet">
        <DialogProvider>
          {/* as never : la vue d'un message ne lit que la langue et la traduction. */}
          <LanguageContext.Provider value={francais as never}>
            <VSCodeProvider>
              {["msg_1", "msg_2", "msg_3"].map((id) => (
                <section id={id}>
                  <VscodeUserMessage
                    message={message(id)}
                    parts={[{ id: `part_${id}`, sessionID: "ses_1", messageID: id, type: "text", text: id }]}
                    queued={enAttente.some((ligne) => ligne.turn === id)}
                    envoyable={premierEnAttente(enAttente) === id}
                  />
                </section>
              ))}
            </VSCodeProvider>
          </LanguageContext.Provider>
        </DialogProvider>
      </DataProvider>
    </I18nProvider>
  ),
  racine,
)
await win.happyDOM.waitUntilComplete()

const boutons = [...racine.querySelectorAll<HTMLButtonElement>('[data-slot="user-message-send-now"]')]
assert.equal(boutons.length, 1, racine.innerHTML)
assert.equal(boutons[0]!.closest("section")?.id, "msg_2", "sur le premier message en attente")
assert.equal(boutons[0]!.getAttribute("aria-label"), "Envoyer maintenant")

if (process.argv.includes("clic")) {
  demandes.length = 0
  boutons[0]!.click()
  assert.deepEqual(demandes, [{ type: "kuaEnvoyerMaintenant", sessionID: "ses_1", messageID: "msg_2" }])
}
process.exit(0)
