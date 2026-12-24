// kua_change: fichier propre à Kua (N5a, « Réessayer qui marche »).
// La carte d'erreur réelle (ErrorDisplay) rendue pour les lignes d'erreur que calcule le fil (transcriptRows, avec
// les erreurs cachées du vrai SessionProvider), sous happy-dom. Après une panne du modèle épuisée en fin de tour,
// la carte porte « Réessayer » (« Retry » en anglais) ; un clic envoie la reprise (`resumeSession`) sur le message
// en erreur et cache la carte, sans nouveau message de l'utilisateur. Un accès refusé se reprend aussi (M6b-2) ; un
// tour de mission : la carte reste, sans « Réessayer ».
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
const { For } = await import("solid-js")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider, useSession } = await import("../../../webview-ui/src/context/session")
const { messageTurns } = await import("../../../webview-ui/src/context/session-queue")
const { transcriptRows } = await import("../../../webview-ui/src/context/transcript-rows")
const { ErrorDisplay } = await import("../../../webview-ui/src/components/chat/ErrorDisplay")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")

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

const ref = { value: undefined as ReturnType<typeof useSession> | undefined }
const Fil = () => {
  const session = useSession()
  ref.value = session
  // Les lignes d'erreur du fil, calculées comme MessageList (cartes cachées comprises).
  const erreurs = () =>
    transcriptRows(
      messageTurns(session.messages(), undefined, (message) => session.getParts(message.id)),
      (id) => session.getParts(id),
      { hidden: session.isErrorHidden },
    ).flatMap((row) => (row.type === "error" ? [row] : []))
  return (
    <For each={erreurs()}>
      {(row) => (
        <div data-carte={row.message.id}>
          {/* as : comme TranscriptRow, l'erreur du fil est passée au type de l'erreur du SDK */}
          <ErrorDisplay error={row.error as never} messageID={row.message.id} />
        </div>
      )}
    </For>
  )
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

const PANNE = { name: "APIError", data: { message: "Internal Server Error", statusCode: 500, isRetryable: true } }
const CLE = { name: "APIError", data: { message: "Invalid API key", statusCode: 401, isRetryable: false } }

// Ouvre une session : une demande (écrite ou synthétique, comme un tour de /goal) et sa réponse en erreur.
async function session(id: string, erreur: typeof PANNE, ecrite = true) {
  const creee = "2026-01-01T00:00:00.000Z"
  await emit({ type: "sessionCreated", session: { id, title: id, createdAt: creee, updatedAt: creee } })
  ref.value!.setCurrentSessionID(id)
  await emit({
    type: "messagesLoaded",
    sessionID: id,
    mode: "replace",
    messages: [
      {
        id: `${id}-demande`,
        sessionID: id,
        role: "user",
        createdAt: creee,
        parts: [
          {
            id: `${id}-texte`,
            sessionID: id,
            messageID: `${id}-demande`,
            type: "text",
            text: ecrite ? "Explique ce code" : "Continue working toward the goal.",
            ...(ecrite ? {} : { synthetic: true }),
          },
        ],
      },
      {
        id: `${id}-reponse`,
        sessionID: id,
        role: "assistant",
        parentID: `${id}-demande`,
        createdAt: creee,
        time: { created: 1, completed: 2 },
        error: erreur,
      },
    ],
  })
  await emit({ type: "sessionStatus", sessionID: id, status: "idle" })
  const carte = host.querySelector(`[data-carte="${id}-reponse"] [role="alert"]`)
  assert(carte, `carte d'erreur absente (${id})`)
  return carte
}
const reessayer = (carte: Element) => carte.querySelector<HTMLButtonElement>('[data-kua="reessayer"]')

try {
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })

  // Nominal : panne épuisée ; la carte porte « Réessayer » ; un clic reprend le tour sur la même demande et cache
  // la carte, sans nouvel envoi de l'utilisateur.
  {
    const carte = await session("panne", PANNE)
    const bouton = reessayer(carte)
    assert(bouton, "« Réessayer » absent de la carte d'une panne épuisée")
    assert.equal(bouton.textContent?.trim(), "Réessayer")
    const avant = sent.length
    bouton.click()
    await settle()
    const envoyes = sent.slice(avant)
    const reprise = envoyes.find((message) => message.type === "resumeSession")
    assert(reprise, "le clic sur Réessayer n'a pas demandé la reprise")
    assert.equal((reprise as { messageID?: string }).messageID, "panne-reponse", "reprise sur le message en erreur")
    assert.equal(
      envoyes.some((message) => message.type === "sendMessage"),
      false,
      "Réessayer ne doit pas envoyer un nouveau message",
    )
    assert.equal(ref.value!.isErrorHidden("panne-reponse"), true, "l'erreur reprise doit être cachée")
    assert.equal(host.querySelector('[data-carte="panne-reponse"]'), null, "la carte doit disparaître après le clic")
  }

  // Nominal (M6b-2) : accès refusé en fin de tour ; « Réessayer » est là.
  {
    const carte = await session("cle", CLE)
    assert.equal(reessayer(carte)?.textContent?.trim(), "Réessayer", "Réessayer pour un accès refusé")
  }

  // Échec : accès refusé pendant un tour de mission ; pas de « Réessayer ».
  {
    const carte = await session("cle-mission", CLE, false)
    assert.equal(reessayer(carte), null, "pas de Réessayer pour un accès refusé en mission")
  }

  // Limite : tour de mission (demande synthétique) en panne ; pas de Réessayer.
  {
    const carte = await session("mission", PANNE, false)
    assert.equal(reessayer(carte), null, "pas de Réessayer pour un tour de mission")
  }

  // Anglais : « Retry ».
  {
    langue.value = "en"
    const carte = await session("panne-en", PANNE)
    assert.equal(reessayer(carte)?.textContent?.trim(), "Retry")
  }
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
