// kua_change: fichier propre à Kua (N6, « la connexion perdue »).
// La carte de la panne A (kua/carte-connexion.tsx), telle que MessageList la rend à la suite du fil, et la ligne
// d'activité réelle (WorkingIndicator), sous happy-dom. Pendant l'état « offline » de la session courante (le moteur
// attend le retour de la connexion au modèle) : carte de Kua (rôle d'alerte, pictogramme Refusé, titre et phrase en
// français et en anglais, Réessayer seul et principal), aucun texte brut du moteur ni de Kilo, ni dans la carte ni
// dans la ligne d'activité, qui garde le signe « en cours » seul. Réessayer envoie à l'extension la réponse à
// l'attente de cette session (kuaReessayerConnexion) ; la carte reste tant que la session est hors ligne (modèle encore
// injoignable : nouvelle attente), et part à la reprise. Une autre session hors ligne ne la montre pas.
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
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider, useSession } = await import("../../../webview-ui/src/context/session")
const { WorkingIndicator } = await import("../../../webview-ui/src/components/shared/WorkingIndicator")
const { CarteConnexionKua } = await import("../../../webview-ui/src/kua/carte-connexion")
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
  ref.value = useSession()
  return (
    <div class="message-list">
      <CarteConnexionKua />
      <div data-activite>
        <WorkingIndicator />
      </div>
    </div>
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

// Textes bruts du moteur (SessionNetwork.message) et de Kilo (session.status.offline) : jamais à l'écran.
const BRUT = "Unable to connect. Is the computer able to access the url?"
const MOTS_INTERDITS = [
  "offline",
  "Offline",
  "Unable to connect",
  "Connection refused",
  "ECONNREFUSED",
  "Network request failed",
  "Réseau déconnecté",
  "Network disconnected",
  "reconnect",
  "Kilo",
]
const PICTO_REFUSE = "M4.4 4.4l3.2 3.2M7.6 4.4L4.4 7.6"
const creee = "2026-01-01T00:00:00.000Z"
const demande = (id: string) => ({
  id: `${id}-demande`,
  sessionID: id,
  role: "user",
  createdAt: creee,
  parts: [{ id: `${id}-texte`, sessionID: id, messageID: `${id}-demande`, type: "text", text: "Explique ce code" }],
})

async function ouvrir(id: string) {
  await emit({ type: "sessionCreated", session: { id, title: id, createdAt: creee, updatedAt: creee } })
  ref.value!.setCurrentSessionID(id)
  await emit({ type: "messagesLoaded", sessionID: id, mode: "replace", messages: [demande(id)] })
  await emit({ type: "sessionStatus", sessionID: id, status: "busy" })
}
const horsLigne = (id: string) => emit({ type: "sessionStatus", sessionID: id, status: "offline", message: BRUT })
const cartes = () => [...host.querySelectorAll('[data-kua="carte-erreur"]')]

function aucunTexteBrut(contexte: string) {
  const texte = host.textContent ?? ""
  for (const mot of MOTS_INTERDITS) assert(!texte.includes(mot), `« ${mot} » affiché (${contexte}) : ${texte}`)
}

// La carte de la panne A : une seule, dans le fil, rôle d'alerte, titre, phrase et pictogramme ; rend ses boutons.
function carteConnexion(contexte: string) {
  const toutes = cartes()
  assert.equal(toutes.length, 1, `une seule carte attendue (${contexte}), ${toutes.length} vue(s)`)
  const carte = toutes[0]!
  assert(carte.closest(".message-list"), `carte hors du fil (${contexte})`)
  assert.equal(carte.getAttribute("data-cas"), "connexion", `cas de la carte (${contexte})`)
  assert.equal(carte.getAttribute("role"), "alert", `rôle d'alerte (${contexte})`)
  const titre = carte.querySelector('[data-slot="kua-erreur-titre"]')
  const phrase = carte.querySelector('p[data-slot="kua-erreur-phrase"]')
  assert.equal(titre?.textContent?.trim(), texteKua(langue.value, "kua.erreur.connexion.titre"), `titre (${contexte})`)
  assert.equal(phrase?.textContent?.trim(), texteKua(langue.value, "kua.erreur.connexion.phrase"), `phrase (${contexte})`)
  assert(texteKua(langue.value, "kua.erreur.connexion.titre"), `texte de Kua manquant (${contexte})`)
  const picto = titre?.querySelector('svg[data-kua="refuse"]')
  assert(picto, `pictogramme Refusé absent (${contexte})`)
  assert.equal(picto.querySelector("path")?.getAttribute("d"), PICTO_REFUSE)
  aucunTexteBrut(contexte)
  return [...carte.querySelectorAll("button")]
}

try {
  await settle()
  await emit({ type: "ready", serverInfo: { port: 1 } })

  for (const l of ["fr", "en"]) {
    langue.value = l
    const id = `connexion-${l}`
    await ouvrir(id)
    assert.equal(cartes().length, 0, `aucune carte pendant un tour qui avance (${l})`)

    // Nominal : la session attend la connexion ; carte, Réessayer seul et principal, ligne d'activité sans texte.
    await horsLigne(id)
    const boutons = carteConnexion(`hors ligne ${l}`)
    assert.equal(boutons.length, 1, `un seul bouton (${l})`)
    assert.equal(boutons[0]!.textContent?.trim(), texteKua(l, "common.retry"))
    assert.equal(boutons[0]!.getAttribute("data-kua"), "reessayer")
    assert.equal(boutons[0]!.getAttribute("data-variante"), "principal", `Réessayer est le bouton principal (${l})`)
    const ligne = host.querySelector("[data-activite] .working-indicator")
    assert(ligne, `ligne d'activité absente (${l})`)
    assert(ligne.querySelector('[data-kua="en-cours"]'), `signe « en cours » de Kua absent (${l})`)

    // Réessayer : la réponse à l'attente de cette session part vers l'extension.
    const avant = sent.length
    boutons[0]!.click()
    await settle()
    const envoyes = sent.slice(avant) as unknown as { type: string; sessionID?: string }[] // as : message propre à Kua
    const reponse = envoyes.find((m) => m.type === "kuaReessayerConnexion")
    assert(reponse, `le clic sur Réessayer n'a rien envoyé (${l}) : ${JSON.stringify(envoyes)}`)
    assert.equal(reponse.sessionID, id, `Réessayer vise la session courante (${l})`)

    // Limite : modèle encore injoignable, nouvelle attente : la carte reste, une seule.
    await emit({ type: "sessionStatus", sessionID: id, status: "retry", attempt: 0, message: "Reconnected", next: Date.now() })
    await horsLigne(id)
    carteConnexion(`nouvelle attente ${l}`)

    // Reprise : le tour repart, la carte part ; puis la fin du tour.
    await emit({ type: "sessionStatus", sessionID: id, status: "busy" })
    assert.equal(cartes().length, 0, `carte encore là à la reprise (${l})`)
    await emit({ type: "sessionStatus", sessionID: id, status: "idle" })
    assert.equal(cartes().length, 0, `carte là après la fin du tour (${l})`)
  }

  // Échec de portée : une autre session hors ligne ne montre pas sa carte dans la session courante.
  {
    langue.value = "fr"
    await ouvrir("autre")
    await ouvrir("courante")
    await horsLigne("autre")
    assert.equal(cartes().length, 0, "la carte d'une autre session ne doit pas paraître")
    aucunTexteBrut("autre session hors ligne")
  }
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
