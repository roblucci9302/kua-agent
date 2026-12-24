// kua_change: fichier propre à Kua (M6b-2, « la limite et les pannes »).
// La carte d'erreur réelle (ErrorDisplay) rendue pour les lignes d'erreur du fil, sous happy-dom. Deux séries, choisies
// par l'argument : « limite » (limite du jour : heure locale lue dans la date du message, jour passé, faux refus ; le
// fuseau est celui du processus, réglé par l'essai à UTC+1) et « pannes » (très demandé, ne répond pas, accès refusé :
// Réessayer quand la reprise est permise, sinon une phrase qui ne dit pas de réessayer). Textes écrits en dur.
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

type Erreur = { name: string; data: Record<string, unknown> }
type Dates = { createdAt: string; time?: { created: number; completed?: number } }
const ancienne = "2020-01-01T00:00:00.000Z"

let numero = 0
// Ouvre une session neuve : une demande (écrite ou synthétique, comme un tour de /goal) et sa réponse en erreur ;
// `suite` ajoute un second échange réussi, de sorte que la carte n'est plus la dernière. Rend la carte et ses boutons.
async function carte(erreur: Erreur, options: { ecrite?: boolean; suite?: boolean; dates?: Dates } = {}) {
  const id = `session-${++numero}`
  const ecrite = options.ecrite ?? true
  const demande = (n: number) => ({
    id: `${id}-demande-${n}`,
    sessionID: id,
    role: "user",
    createdAt: ancienne,
    parts: [
      {
        id: `${id}-texte-${n}`,
        sessionID: id,
        messageID: `${id}-demande-${n}`,
        type: "text",
        text: ecrite ? "Explique ce code" : "Continue working toward the goal.",
        ...(ecrite ? {} : { synthetic: true }),
      },
    ],
  })
  const reponse = (n: number, echec?: Erreur) => ({
    id: `${id}-reponse-${n}`,
    sessionID: id,
    role: "assistant",
    parentID: `${id}-demande-${n}`,
    ...(options.dates ?? { createdAt: ancienne }),
    ...(echec ? { error: echec } : {}),
  })
  await emit({ type: "sessionCreated", session: { id, title: id, createdAt: ancienne, updatedAt: ancienne } })
  ref.value!.setCurrentSessionID(id)
  const messages = [demande(1), reponse(1, erreur), ...(options.suite ? [demande(2), reponse(2)] : [])]
  await emit({ type: "messagesLoaded", sessionID: id, mode: "replace", messages })
  await emit({ type: "sessionStatus", sessionID: id, status: "idle" })
  const element = host.querySelector(`[data-carte="${id}-reponse-1"] [data-kua="carte-erreur"]`)
  assert(element, `carte de Kua absente (${id})`)
  const texte = (slot: string) => element.querySelector(`[data-slot="kua-erreur-${slot}"]`)?.textContent?.trim()
  return {
    reponse: `${id}-reponse-1`,
    cas: element.getAttribute("data-cas"),
    titre: texte("titre"),
    phrase: texte("phrase"),
    boutons: [...element.querySelectorAll("button")],
  }
}

const api_ = (data: Record<string, unknown>): Erreur => ({ name: "APIError", data })
const MARQUE = { "x-kua-erreur": "kua_plafond" }
const PLAFOND = api_({ message: "Le plafond", statusCode: 402, isRetryable: false, responseHeaders: MARQUE })
const JOUR_MS = 86_400_000

async function limite() {
  const maintenant = Date.now()
  const textes = {
    fr: {
      titre: "La limite d'IA du jour est atteinte",
      phrase: "L'IA reprend à 01:00. Tu peux continuer à coder.",
      passe: "La limite d'IA du jour était atteinte",
      repris: "L'IA a repris.",
    },
    en: {
      titre: "Today's AI limit is reached",
      phrase: "AI is back at 1:00 AM. You can keep coding.",
      passe: "The daily AI limit was reached",
      repris: "AI is back.",
    },
  }
  for (const l of ["fr", "en"] as const) {
    langue.value = l
    const attendu = textes[l]
    // Nominal : la date du message en millisecondes passe avant `createdAt`.
    for (const dates of [
      { createdAt: ancienne, time: { created: maintenant } },
      { createdAt: new Date(maintenant).toISOString() },
    ]) {
      const lu = await carte(PLAFOND, { dates })
      assert.equal(lu.cas, "plafond", `cas (${l})`)
      assert.equal(lu.titre, attendu.titre)
      assert.equal(lu.phrase, attendu.phrase)
      assert.equal(lu.boutons.length, 0, `aucun bouton pour la limite (${l})`)
    }
    // Limite : relue deux jours plus tard, la carte parle au passé, toujours sans bouton.
    {
      const lu = await carte(PLAFOND, { dates: { createdAt: ancienne, time: { created: maintenant - 2 * JOUR_MS } } })
      assert.equal(lu.titre, attendu.passe)
      assert.equal(lu.phrase, attendu.repris)
      assert.equal(lu.boutons.length, 0, `aucun bouton une fois le jour passé (${l})`)
    }
    // Échec : un 402 sans notre en-tête, même si son texte et son corps parlent de la limite, n'y fait pas croire.
    {
      const faux = api_({
        message: "kua_plafond : limite du jour",
        statusCode: 402,
        isRetryable: false,
        responseBody: JSON.stringify({ error: { code: "kua_plafond", type: "kua_plafond" } }),
      })
      const lu = await carte(faux, { dates: { createdAt: ancienne, time: { created: maintenant } } })
      assert.equal(lu.cas, "autre", `faux refus (${l})`)
      assert.equal(lu.boutons.length, 0)
    }
    // Échec : même marqué réessayable, un 402 ne se reprend jamais.
    {
      const erreur = api_({ message: "plafond", statusCode: 402, isRetryable: true, responseHeaders: MARQUE })
      const lu = await carte(erreur, { dates: { createdAt: ancienne, time: { created: maintenant } } })
      assert.equal(lu.cas, "plafond")
      assert.equal(lu.boutons.length, 0, `jamais de Réessayer pour un 402 (${l})`)
    }
  }
}

async function pannes() {
  const demande = api_({ message: "Too Many Requests", statusCode: 429, isRetryable: true })
  const serre = api_({ message: "Too Many Requests", statusCode: 429, isRetryable: false })
  const panne = api_({ message: "Internal Server Error", statusCode: 500, isRetryable: true })
  const refus401 = api_({ message: "Unauthorized", statusCode: 401, isRetryable: false })
  const refus403 = api_({ message: "Forbidden", statusCode: 403, isRetryable: false })
  const fournisseur: Erreur = { name: "ProviderAuthError", data: { providerID: "kua", message: "Refus" } }
  const textes = {
    fr: {
      reessayer: "Réessayer",
      sature: [
        "Le modèle est très demandé",
        "Kua a réessayé plusieurs fois. Ta demande est gardée : réessaie dans un moment.",
        "Trop de demandes arrivent en même temps. Choisis un autre modèle ou renvoie ta demande plus tard.",
      ],
      panne: [
        "Le modèle ne répond pas",
        "Kua a réessayé plusieurs fois, sans succès. Ta demande est gardée : réessaie dans un moment.",
        "Kua n'a pas eu de réponse du modèle. Choisis un autre modèle ou renvoie ta demande.",
      ],
      cle: [
        "Kua n'a pas accès à ce modèle",
        "Le service a refusé ta demande. Réessaie dans un instant.",
        "Le service a refusé ta demande. Choisis un autre modèle ou renvoie-la.",
      ],
    },
    en: {
      reessayer: "Retry",
      sature: [
        "The model is in high demand",
        "Kua tried several times. Your request is kept: try again in a moment.",
        "Too many requests are coming in at once. Pick another model or send your request again later.",
      ],
      panne: [
        "The model isn't responding",
        "Kua tried several times without success. Your request is kept: try again in a moment.",
        "Kua got no answer from the model. Pick another model or send your request again.",
      ],
      cle: [
        "Kua doesn't have access to this model",
        "The service refused your request. Try again in a moment.",
        "The service refused your request. Pick another model or send it again.",
      ],
    },
  }
  for (const l of ["fr", "en"] as const) {
    langue.value = l
    const attendu = textes[l]

    // Nominal : la reprise est permise ; la phrase dit de réessayer et le bouton est là, qui reprend ce message.
    for (const [cas, erreur] of [
      ["sature", demande],
      ["panne", panne],
      ["cle", refus401],
      ["cle", refus403],
    ] as const) {
      const lu = await carte(erreur)
      assert.equal(lu.cas, cas)
      assert.deepEqual([lu.titre, lu.phrase], [attendu[cas][0], attendu[cas][1]], `${cas} avec bouton (${l})`)
      assert.deepEqual(
        lu.boutons.map((bouton) => [bouton.textContent?.trim(), bouton.getAttribute("data-kua")]),
        [[attendu.reessayer, "reessayer"]],
        `un seul bouton, Réessayer (${cas}, ${l})`,
      )
      const avant = sent.length
      lu.boutons[0]!.click()
      await settle()
      const reprise = sent.slice(avant).find((message) => message.type === "resumeSession")
      assert(reprise, `Réessayer n'a pas demandé la reprise (${cas}, ${l})`)
      assert.equal((reprise as { messageID?: string }).messageID, lu.reponse) // as : message de reprise
      assert(!sent.slice(avant).some((message) => message.type === "sendMessage"), "aucun nouveau message")
    }

    // Limite et échec : sans bouton (429 non réessayable, message ancien, tour de mission, refus du fournisseur),
    // aucune phrase ne dit de réessayer.
    for (const [nom, cas, erreur, options] of [
      ["429 non réessayable", "sature", serre, {}],
      ["429 ancien", "sature", demande, { suite: true }],
      ["429 de mission", "sature", demande, { ecrite: false }],
      ["panne ancienne", "panne", panne, { suite: true }],
      ["panne de mission", "panne", panne, { ecrite: false }],
      ["401 ancien", "cle", refus401, { suite: true }],
      ["401 de mission", "cle", refus401, { ecrite: false }],
      ["ProviderAuthError", "cle", fournisseur, {}],
    ] as const) {
      const lu = await carte(erreur, options)
      assert.equal(lu.cas, cas, nom)
      assert.equal(lu.boutons.length, 0, `aucun bouton : ${nom} (${l})`)
      assert.deepEqual([lu.titre, lu.phrase], [attendu[cas][0], attendu[cas][2]], `${nom} sans bouton (${l})`)
      assert(!/réessaie|try again|retry/i.test(lu.phrase ?? ""), `« ${lu.phrase} » dit de réessayer sans bouton`)
    }
  }
}

try {
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await (process.argv[2] === "limite" ? limite() : pannes())
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
