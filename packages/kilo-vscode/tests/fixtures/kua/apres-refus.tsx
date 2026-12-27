// kua_change: fichier propre à Kua (« après un refus, le panneau parle »).
// Le vrai AutreSolution sur le vrai SessionProvider, sous happy-dom ; le cas à jouer est l'argument.
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { WebviewMessage } from "../../../webview-ui/src/types/messages"

const window = new Window({ url: "http://localhost" })
Object.defineProperty(window, "origin", { value: window.location.origin })
Object.defineProperty(window.document, "hasFocus", { value: () => true })
const sent: WebviewMessage[] = []
const api = {
  postMessage: (message: WebviewMessage) => sent.push(message),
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

// Les modules de la vue lisent `window` à l'import : ils se chargent après l'installation de happy-dom.
const { render } = await import("solid-js/web")
const { createSignal } = await import("solid-js")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider, useSession } = await import("../../../webview-ui/src/context/session")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")
const { AutreSolution } = await import("../../../webview-ui/src/kua/autre-solution")

const config = {
  config: () => ({}),
  globalConfig: () => ({}),
  globalDraft: () => ({}),
  projectConfig: () => ({}),
  collections: () => ({}),
  settings: () => ({}),
  shortcuts: () => ({ bindings: {}, selection: false }),
  features: () => ({ indexing: false, sandboxControls: false, backgroundSubagents: false }),
  loading: () => false,
  isDirty: () => false,
  saving: () => false,
  saveError: () => null,
  updateConfig: () => {},
  updateGlobalConfig: () => {},
  updateProjectConfig: () => {},
  updateSetting: () => {},
  applySetting: () => {},
  saveConfig: () => {},
  discardConfig: () => {},
}
const langue = { value: "fr" }
const language = {
  locale: () => langue.value,
  setLocale: () => {},
  userOverride: () => "",
  t: (cle: string) => texteKua(langue.value, cle) ?? cle,
}

const [lecture, setLecture] = createSignal(false)
const ref = { value: undefined as ReturnType<typeof useSession> | undefined }
const Fil = () => {
  ref.value = useSession()
  return <AutreSolution readonly={lecture()} />
}

const host = document.createElement("div")
document.body.append(host)
const dispose = render(
  () => (
    <VSCodeProvider>
      <DialogProvider>
        <ServerProvider>
          <ProviderProvider>
            <ConfigContext.Provider value={config as never}>
              <LanguageContext.Provider value={language as never}>
                <NotificationsProvider>
                  <SessionProvider>
                    <Fil />
                  </SessionProvider>
                </NotificationsProvider>
              </LanguageContext.Provider>
            </ConfigContext.Provider>
          </ProviderProvider>
        </ServerProvider>
      </DialogProvider>
    </VSCodeProvider>
  ),
  host,
)

const settle = async () => {
  await Promise.resolve()
  await window.happyDOM.waitUntilComplete()
}
const emit = async (data: { type: string; [key: string]: unknown }) => {
  post(structuredClone(data))
  await settle()
}

const SEUL = "The user rejected permission to use this specific tool call."
const AVEC = "The user rejected permission to use this specific tool call with the following feedback: lance les essais"
const PHRASES = {
  commande: "Cette commande n'a pas été lancée. Dis-moi quoi faire à la place, ou demande une autre solution.",
  outil: "L'agent s'est arrêté là. Dis-moi quoi faire à la place, ou demande une autre solution.",
}
const DEMANDE =
  "J'ai refusé cette action. Ne la fais pas, ni rien qui ait le même effet. Explique en deux phrases à quoi elle servait, puis propose une autre solution, sans rien lancer ni modifier."

type Outil = [outil: string, erreur?: string]

const zones = () => [...host.querySelectorAll('[data-kua="apres-refus"]')]
const bouton = () => host.querySelector<HTMLButtonElement>('[data-kua="autre-solution"]')
const phrase = () => zones()[0]?.querySelector("p")?.textContent
const envois = () => sent.filter((message) => message.type === "sendMessage")

// Ouvre une session dont le dernier message porte ces outils.
async function session(
  id: string,
  outils: Outil[],
  options: { ecrite?: boolean; suite?: boolean; infos?: Record<string, unknown>; etat?: string } = {},
) {
  const creee = "2026-01-01T00:00:00.000Z"
  const message = (nom: string, role: string, parts: Record<string, unknown>[]) => ({
    id: `${id}-${nom}`,
    sessionID: id,
    role,
    createdAt: creee,
    time: { created: 1, completed: 2 },
    ...(role === "assistant" ? { parentID: `${id}-1` } : {}),
    parts: parts.map((part, rang) => ({
      id: `${id}-${nom}-${rang}`,
      sessionID: id,
      messageID: `${id}-${nom}`,
      ...part,
    })),
  })
  await emit({
    type: "sessionCreated",
    session: { id, title: id, createdAt: creee, updatedAt: creee, ...options.infos },
  })
  ref.value!.setCurrentSessionID(id)
  await emit({
    type: "messagesLoaded",
    sessionID: id,
    mode: "replace",
    messages: [
      message("1", "user", [
        { type: "text", text: "Fais-le", ...(options.ecrite === false ? { synthetic: true } : {}) },
      ]),
      message(
        "2",
        "assistant",
        outils.map(([tool, error]) => ({
          type: "tool",
          tool,
          callID: tool,
          state: error
            ? { status: "error", input: {}, error }
            : { status: "completed", input: {}, output: "", title: tool },
        })),
      ),
      ...(options.suite ? [message("3", "assistant", [{ type: "text", text: "Voilà." }])] : []),
    ],
  })
  await emit({ type: "sessionStatus", sessionID: id, status: options.etat ?? "idle" })
}

const CAS: Record<string, () => Promise<void>> = {
  async commande() {
    await session("une", [["bash", SEUL]])
    assert.equal(phrase(), PHRASES.commande)
    assert.equal(bouton()?.textContent?.trim(), "Une autre solution")
    assert.equal(bouton()?.getAttribute("data-variante"), "secondaire")
    await session("trois", [["bash", SEUL], ["bash", SEUL], ["bash", SEUL]])
    assert.equal(zones().length, 1, "une seule phrase pour plusieurs refus")
    assert.equal(host.querySelectorAll('[data-kua="autre-solution"]').length, 1)
    assert.equal(envois().length, 0, "aucun appel au modèle sans un clic")
  },
  async outil() {
    await session("edition", [["edit", SEUL]])
    assert.equal(phrase(), PHRASES.outil)
    await session("melange", [["bash", SEUL], ["write", SEUL]])
    assert.equal(phrase(), PHRASES.outil)
    // Une autre commande du même message a tourné : ne pas dire que rien n'a été lancé.
    await session("tournee", [["bash"], ["bash", SEUL]])
    assert.equal(phrase(), PHRASES.outil)
  },
  async aucun() {
    await session("message", [["bash", AVEC]])
    assert.equal(zones().length, 0, "le refus portait un message")
    await session("message-et-seul", [["bash", AVEC], ["bash", SEUL]])
    assert.equal(phrase(), PHRASES.outil, "refuser une carte refuse les autres, sans message : l'agent s'est arrêté")
    await session("panne", [["bash", "ENOENT: no such file or directory"]])
    assert.equal(zones().length, 0, "pas un refus")
    await session("fini", [["bash"]])
    assert.equal(zones().length, 0, "rien de refusé")
    await session("ancien", [["bash", SEUL]], { suite: true })
    assert.equal(zones().length, 0, "le refus n'est pas dans le dernier message")
  },
  async tour() {
    await session("occupee", [["bash", SEUL]], { etat: "busy" })
    assert.equal(zones().length, 0, "le tour n'est pas fini")
    await emit({ type: "sessionStatus", sessionID: "occupee", status: "idle" })
    assert.equal(zones().length, 1)
    assert.equal(ref.value!.sendMessage("Fais autre chose"), true)
    await settle()
    assert.equal(zones().length, 0, "un message est parti")
  },
  async ailleurs() {
    await session("sous-agent", [["bash", SEUL]], { infos: { parentID: "parente" } })
    assert.equal(zones().length, 0, "sous-agent")
    await session("mission", [["bash", SEUL]], { ecrite: false })
    assert.equal(zones().length, 0, "tour de mission")
    await session("objectif", [["bash", SEUL]], { infos: { goal: { text: "but", active: true } } })
    assert.equal(zones().length, 0, "mission en cours")
    await session("lue", [["bash", SEUL]])
    assert.equal(zones().length, 1)
    setLecture(true)
    await settle()
    assert.equal(zones().length, 0, "lecture seule")
  },
  async clic() {
    await session("clic", [["bash", SEUL]])
    const cible = bouton()
    assert(cible, "bouton absent")
    cible.click()
    cible.click()
    await settle()
    assert.equal(envois().length, 1, "un seul message")
    // as : filtré sur « sendMessage » juste au-dessus.
    const envoi = envois()[0] as Extract<WebviewMessage, { type: "sendMessage" }>
    assert.equal(envoi.text, DEMANDE)
    assert.equal(envoi.sessionID, "clic")
    assert.equal(envoi.providerID, "faux")
    assert.equal(envoi.modelID, "faux-modele")
    assert.equal(
      ref.value!.messages().at(-1)?.role,
      "user",
      "la demande est visible dans le fil, comme un message ordinaire",
    )
    assert.equal(zones().length, 0, "le bouton disparaît dès que le message part")
  },
  async anglais() {
    langue.value = "en"
    await session("english", [["bash", SEUL]])
    assert.equal(phrase(), "This command was not run. Tell me what to do instead, or ask for another solution.")
    assert.equal(bouton()?.textContent?.trim(), "Another solution")
    bouton()!.click()
    await settle()
    assert.equal(
      // as : seul envoi de ce cas.
      (envois()[0] as { text?: string } | undefined)?.text,
      "I denied this action. Do not do it, or anything with the same effect. Explain in two sentences what it was for, then suggest another solution, without running or changing anything.",
    )
    await session("english-edit", [["edit", SEUL]])
    assert.equal(phrase(), "The agent stopped there. Tell me what to do instead, or ask for another solution.")
  },
}

try {
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit({ type: "recentsLoaded", recents: [{ providerID: "faux", modelID: "faux-modele" }] })
  await emit({
    type: "providersLoaded",
    ready: true,
    organizationId: null,
    providers: {
      faux: { id: "faux", name: "Faux", models: { "faux-modele": { id: "faux-modele", name: "Faux modele" } } },
    },
    connected: ["faux"],
    defaults: { faux: "faux-modele" },
    defaultSelection: { providerID: "faux", modelID: "faux-modele" },
    authMethods: {},
    authStates: {},
  })
  const cas = CAS[process.argv[2] ?? ""]
  assert(cas, `cas inconnu : ${process.argv[2]}`)
  await cas()
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
