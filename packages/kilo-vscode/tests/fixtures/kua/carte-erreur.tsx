// kua_change: fichier propre à Kua (N5b, « la carte d'erreur de Kua »).
// La carte d'erreur réelle (ErrorDisplay) rendue pour les lignes d'erreur que calcule le fil (transcriptRows, avec
// les erreurs cachées du vrai SessionProvider), et la ligne d'activité réelle (WorkingIndicator), sous happy-dom.
// Trois cas, chacun avec sa phrase de Kua en français et en anglais, jamais le texte brut du fournisseur, ni
// « Kilo », ni le repli « Détails » : panne épuisée (Réessayer principal quand la reprise est possible, sans bouton
// sinon, et la phrase ne dit pas de réessayer), accès refusé (Réessayer quand la reprise est possible, jamais les
// réglages), autre erreur (aucun bouton). Le
// détail technique part au journal (console). Les cas propres à Kilo gardent leur carte. Pendant une nouvelle
// tentative, la ligne d'activité dit « Nouvelle tentative… » avec le signe « en cours », sans texte brut, sans
// compte à rebours ni bouton rouge.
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

// Le détail technique part au journal : ce que la carte envoie à la console est gardé ici.
const journal: string[] = []
for (const niveau of ["log", "info", "warn", "error", "debug"] as const) {
  const origine = console[niveau].bind(console)
  console[niveau] = (...args: unknown[]) => {
    journal.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "))
    if (niveau === "error") origine(...args)
  }
}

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
const { WorkingIndicator } = await import("../../../webview-ui/src/components/shared/WorkingIndicator")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")
const { dict: fr } = await import("../../../webview-ui/src/i18n/fr")
const { dict: en } = await import("../../../webview-ui/src/i18n/en")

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
// Comme context/language.tsx : le texte de Kua d'abord, puis le dictionnaire de Kilo de la langue.
const langue = { value: "fr" }
const dictionnaires: Record<string, Record<string, string>> = { fr, en }
const language = {
  locale: () => langue.value,
  setLocale: () => {},
  userOverride: () => "",
  t: (cle: string) => texteKua(langue.value, cle) ?? dictionnaires[langue.value]?.[cle] ?? en[cle as keyof typeof en] ?? cle,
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
    <>
      <For each={erreurs()}>
        {(row) => (
          <div data-carte={row.message.id}>
            {/* as : comme TranscriptRow, l'erreur du fil est passée au type de l'erreur du SDK */}
            <ErrorDisplay error={row.error as never} messageID={row.message.id} />
          </div>
        )}
      </For>
      <div data-activite>
        <WorkingIndicator />
      </div>
    </>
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

// Textes bruts du fournisseur : jamais à l'écran, toujours au journal.
const BRUT_PANNE = "Panne simulée du faux modèle"
const BRUT_CLE = "Invalid API key sk-faux"
const BRUT_AUTRE = "boom du fournisseur"
const PANNE = { name: "APIError", data: { message: BRUT_PANNE, statusCode: 500, isRetryable: true } }
const CLE = { name: "APIError", data: { message: BRUT_CLE, statusCode: 401, isRetryable: false } }
const AUTRE = { name: "UnknownError", data: { message: BRUT_AUTRE } }
// Cas propre à Kilo (modèle payant sans compte) : sa carte reste celle de Kilo.
const PAYANT = {
  name: "APIError",
  data: {
    message: "Paid model",
    statusCode: 401,
    isRetryable: false,
    responseBody: JSON.stringify({ error: { code: "PAID_MODEL_AUTH_REQUIRED" } }),
  },
}
type Erreur = { name: string; data: Record<string, unknown> }

const creee = "2026-01-01T00:00:00.000Z"
const demande = (id: string, n: number, ecrite: boolean) => ({
  id: `${id}-demande-${n}`,
  sessionID: id,
  role: "user",
  createdAt: creee,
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
const reponse = (id: string, n: number, erreur?: Erreur) => ({
  id: `${id}-reponse-${n}`,
  sessionID: id,
  role: "assistant",
  parentID: `${id}-demande-${n}`,
  createdAt: creee,
  time: { created: 1, completed: 2 },
  ...(erreur ? { error: erreur } : {}),
})

// Ouvre une session : une demande (écrite ou synthétique, comme un tour de /goal) et sa réponse en erreur ;
// `suite` ajoute un second échange réussi, de sorte que la carte n'est plus la dernière.
async function session(id: string, erreur: Erreur, options: { ecrite?: boolean; suite?: boolean } = {}) {
  const ecrite = options.ecrite ?? true
  await emit({ type: "sessionCreated", session: { id, title: id, createdAt: creee, updatedAt: creee } })
  ref.value!.setCurrentSessionID(id)
  const messages = [demande(id, 1, ecrite), reponse(id, 1, erreur)]
  if (options.suite) messages.push(demande(id, 2, true), reponse(id, 2))
  await emit({ type: "messagesLoaded", sessionID: id, mode: "replace", messages })
  await emit({ type: "sessionStatus", sessionID: id, status: "idle" })
  const enveloppe = host.querySelector(`[data-carte="${id}-reponse-1"]`)
  assert(enveloppe, `ligne d'erreur absente (${id})`)
  return enveloppe
}

const MOTS_INTERDITS = ["Kilo", "Details", "Détails", BRUT_PANNE, BRUT_CLE, BRUT_AUTRE, "Internal Server Error"]
const PICTO_REFUSE = "M4.4 4.4l3.2 3.2M7.6 4.4L4.4 7.6"

// La carte de Kua : rôle d'alerte, pictogramme Refusé, titre et phrase du cas, aucun texte brut ; rend ses boutons.
// `seule` : la phrase d'une carte sans bouton, qui ne dit pas de réessayer (M6b-2).
function carteKua(enveloppe: Element, cas: "panne" | "cle" | "autre", contexte: string, seule = false) {
  const carte = enveloppe.querySelector('[data-kua="carte-erreur"]')
  assert(carte, `carte de Kua absente (${contexte})`)
  assert.equal(carte.getAttribute("role"), "alert", `rôle d'alerte (${contexte})`)
  assert.equal(enveloppe.querySelectorAll('[role="alert"]').length, 1, `une seule alerte (${contexte})`)
  assert.equal(enveloppe.querySelector(".error-card, [data-component='card']"), null, `carte de Kilo absente (${contexte})`)
  const titre = carte.querySelector('[data-slot="kua-erreur-titre"]')
  const phrase = carte.querySelector('p[data-slot="kua-erreur-phrase"]')
  assert.equal(titre?.textContent?.trim(), texteKua(langue.value, `kua.erreur.${cas}.titre`), `titre (${contexte})`)
  const cle = `kua.erreur.${cas}.phrase${seule ? ".seule" : ""}`
  assert(texteKua(langue.value, cle), `texte de Kua manquant : ${cle}`)
  assert.equal(phrase?.textContent?.trim(), texteKua(langue.value, cle), `phrase (${contexte})`)
  const picto = titre?.querySelector('svg[data-kua="refuse"]')
  assert(picto, `pictogramme Refusé absent (${contexte})`)
  assert.equal(picto.getAttribute("viewBox"), "0 0 12 12")
  assert.equal(picto.querySelector("circle")?.getAttribute("r"), "4.9")
  assert.equal(picto.querySelector("path")?.getAttribute("d"), PICTO_REFUSE)
  const texte = carte.textContent ?? ""
  for (const mot of MOTS_INTERDITS) assert(!texte.includes(mot), `« ${mot} » affiché dans la carte (${contexte}) : ${texte}`)
  return [...carte.querySelectorAll("button")]
}

try {
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })

  for (const l of ["fr", "en"]) {
    langue.value = l
    const reessayer = texteKua(l, "common.retry")

    // Nominal : panne épuisée, dernière carte, demande écrite : Réessayer, bouton principal, seul bouton.
    {
      const boutons = carteKua(await session(`panne-${l}`, PANNE), "panne", `panne ${l}`)
      assert.equal(boutons.length, 1, `un seul bouton pour la panne (${l})`)
      assert.equal(boutons[0].textContent?.trim(), reessayer)
      assert.equal(boutons[0].getAttribute("data-kua"), "reessayer")
      assert.equal(boutons[0].getAttribute("data-variante"), "principal", `Réessayer est le bouton principal (${l})`)
      assert(journal.some((ligne) => ligne.includes(BRUT_PANNE)), `détail de la panne absent du journal (${l})`)
      const avant = sent.length
      boutons[0].click()
      await settle()
      const reprise = sent.slice(avant).find((message) => message.type === "resumeSession")
      assert(reprise, `le clic sur Réessayer n'a pas demandé la reprise (${l})`)
      assert.equal(host.querySelector(`[data-carte="panne-${l}-reponse-1"]`), null, "carte cachée après Réessayer")
    }

    // Limite : même panne, tour de mission (demande synthétique) : mêmes textes, aucun bouton ni rangée.
    {
      const enveloppe = await session(`mission-${l}`, PANNE, { ecrite: false })
      assert.equal(carteKua(enveloppe, "panne", `mission ${l}`, true).length, 0, `aucun bouton pour une mission (${l})`)
      assert.equal(enveloppe.querySelector('[data-slot="kua-erreur-actions"]'), null, "aucune rangée de boutons vide")
    }

    // Limite : même panne, carte qui n'est plus la dernière : mêmes textes, aucun bouton.
    {
      const enveloppe = await session(`ancienne-${l}`, PANNE, { suite: true })
      assert.equal(carteKua(enveloppe, "panne", `ancienne ${l}`, true).length, 0, `aucun bouton sur une carte passée (${l})`)
    }

    // Échec : accès refusé sur une carte passée : aucun bouton, et aucun vers les réglages (M4b-3 : il n'y a plus de
    // clé à vérifier).
    {
      const enveloppe = await session(`cle-${l}`, CLE, { suite: true })
      assert.equal(carteKua(enveloppe, "cle", `accès ${l}`, true).length, 0, `aucun bouton sans reprise (${l})`)
      assert(journal.some((ligne) => ligne.includes(BRUT_CLE)), `détail du refus absent du journal (${l})`)
    }

    // Nominal (M6b-2) : accès refusé en fin de tour, un refus passager : Réessayer, principal et seul.
    {
      const boutons = carteKua(await session(`acces-${l}`, CLE), "cle", `accès repris ${l}`)
      assert.equal(boutons.length, 1, `un seul bouton pour l'accès refusé (${l})`)
      assert.equal(boutons[0].textContent?.trim(), reessayer)
      assert.equal(boutons[0].getAttribute("data-kua"), "reessayer")
      assert.equal(boutons[0].getAttribute("data-variante"), "principal")
    }

    // Échec : autre erreur ; aucun bouton.
    {
      const enveloppe = await session(`autre-${l}`, AUTRE)
      assert.equal(carteKua(enveloppe, "autre", `autre ${l}`).length, 0, `aucun bouton pour une autre erreur (${l})`)
      assert(journal.some((ligne) => ligne.includes(BRUT_AUTRE)), `détail de l'autre erreur absent du journal (${l})`)
    }
  }

  // Cas propre à Kilo : sa carte reste la sienne, la carte de Kua n'est pas rendue.
  {
    langue.value = "fr"
    const enveloppe = await session("payant", PAYANT)
    assert.equal(enveloppe.querySelector('[data-kua="carte-erreur"]'), null, "un cas de Kilo ne prend pas la carte de Kua")
    assert(enveloppe.querySelector('[data-component="auth-prompt"]'), "la carte de Kilo du modèle payant doit rester")
  }

  // Ligne d'activité pendant une nouvelle tentative : texte de Kua, signe « en cours », rien d'autre.
  for (const [l, attendu] of [
    ["fr", "Nouvelle tentative…"],
    ["en", "Retrying…"],
  ] as const) {
    langue.value = l
    const id = `retry-${l}`
    await emit({ type: "sessionCreated", session: { id, title: id, createdAt: creee, updatedAt: creee } })
    ref.value!.setCurrentSessionID(id)
    await emit({ type: "messagesLoaded", sessionID: id, mode: "replace", messages: [demande(id, 1, true)] })
    await emit({ type: "sessionStatus", sessionID: id, status: "busy" })
    await emit({
      type: "sessionStatus",
      sessionID: id,
      status: "retry",
      attempt: 1,
      message: BRUT_PANNE,
      next: Date.now() + 8_000,
    })
    const ligne = host.querySelector("[data-activite] .working-indicator")
    assert(ligne, `ligne d'activité absente pendant la nouvelle tentative (${l})`)
    const texte = ligne.textContent ?? ""
    assert(texte.includes(attendu), `« ${attendu} » attendu dans la ligne d'activité : ${texte}`)
    assert(!texte.includes(BRUT_PANNE), `texte brut du fournisseur dans la ligne d'activité : ${texte}`)
    assert(!/\(\d+\s*s\)/.test(texte), `compte à rebours dans la ligne d'activité : ${texte}`)
    assert.equal(ligne.querySelector(".working-count"), null, "compte à rebours affiché")
    assert.equal(ligne.querySelector(".working-cancel"), null, "bouton rouge d'annulation affiché")
    for (const mot of ["Annuler", "Cancel"]) assert(!texte.includes(mot), `« ${mot} » dans la ligne d'activité`)
    assert(ligne.querySelector('[data-kua="en-cours"]'), `signe « en cours » de Kua absent (${l})`)
    await emit({ type: "sessionStatus", sessionID: id, status: "idle" })
  }
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
