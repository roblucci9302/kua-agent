// kua_change: fichier propre à Kua (M6b, « se déconnecter »).
// La page « Compte », et le composeur du Gestionnaire d'agents ou du panneau latéral dans le vrai arbre des contextes,
// sous happy-dom. L'extension est jouée par `post`. Un cas par lancement (premier argument), une langue (second).
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { WebviewMessage } from "../../../webview-ui/src/types/messages"

const window = new Window({ url: "http://localhost" })
Object.defineProperty(window, "origin", { value: window.location.origin })
const sent: WebviewMessage[] = []
const api = {
  postMessage: (message: WebviewMessage) => {
    sent.push(message)
  },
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

const { render } = await import("solid-js/web")
const { Show } = await import("solid-js")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigProvider } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider } = await import("../../../webview-ui/src/context/session")
const { PromptInput } = await import("../../../webview-ui/src/components/chat/PromptInput")
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { WorktreeModeProvider } = await import("../../../webview-ui/src/context/worktree-mode")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")
const { PageCompteKua } = await import("../../../webview-ui/src/kua/page-compte")
const { ConnexionKua } = await import("../../../webview-ui/src/kua/connexion")

const nom = process.argv[2] ?? ""
const langue = process.argv[3] ?? "fr"
const language = {
  locale: () => langue,
  setLocale: () => {},
  userOverride: () => "",
  t: (cle: string) => texteKua(langue, cle) ?? cle,
}

const Composeur = () => (
  <DialogProvider>
    <ServerProvider>
      <ProviderProvider>
        <ConfigProvider>
          <LanguageContext.Provider value={language as never /* comme les autres décors : quatre membres suffisent */}>
            <NotificationsProvider>
              <SessionProvider>
                <IndexingProvider>
                  <MemoryProvider>
                    <SpeechToTextModelsProvider>
                      <Show when={nom === "gestionnaire"} fallback={<PromptInput boxId="lateral" />}>
                        <WorktreeModeProvider>
                          <PromptInput boxId="gestionnaire" />
                        </WorktreeModeProvider>
                      </Show>
                    </SpeechToTextModelsProvider>
                  </MemoryProvider>
                </IndexingProvider>
              </SessionProvider>
            </NotificationsProvider>
          </LanguageContext.Provider>
        </ConfigProvider>
      </ProviderProvider>
    </ServerProvider>
  </DialogProvider>
)
const host = document.createElement("div")
document.body.append(host)
const avecComposeur = nom === "gestionnaire" || nom === "lateral"
/** Le panneau à part charge la même vue que celui de l'agent (App.tsx) : la page y est sous l'écran de connexion. */
const Page = () => (
  <Show when={nom === "panneau-a-part"} fallback={<PageCompteKua />}>
    <ConnexionKua>
      <PageCompteKua />
    </ConnexionKua>
  </Show>
)
const dispose = render(
  () => (
    <VSCodeProvider>
      <Show when={avecComposeur} fallback={<Page />}>
        <Composeur />
      </Show>
    </VSCodeProvider>
  ),
  host,
)

const settle = async () => {
  await new Promise((fin) => setTimeout(fin, 0))
  await window.happyDOM.waitUntilComplete()
}
const emit = async (data: { type: string; [key: string]: unknown }) => {
  post(structuredClone(data))
  await settle()
}
const annoncer = (etat: Record<string, unknown>) => emit({ type: "kuaConnexionEtat", etat, langue, ecran: false })
const un = (repere: string) => {
  const trouves = [...host.querySelectorAll<HTMLElement>(`[data-kua="${repere}"]`)]
  assert(trouves.length <= 1, `${repere} : ${trouves.length} fois`)
  return trouves[0]
}
const lire = (repere: string) => un(repere)?.textContent?.replace(/\s+/g, " ").trim()
const gestes = () => sent.filter((message) => message.type === "kuaConnexion")

const ADRESSE = "invitee@exemple.test"
const dans = (fr: string, en: string) => (langue === "fr" ? fr : en)
const TITRE = dans("Compte", "Account")
const BOUTON = dans("Se déconnecter", "Sign out")
const ABSENT = dans("Connecte-toi dans le panneau de l'agent.", "Sign in from the agent panel.")

const bouton = () => {
  const trouve = un("compte-deconnecter")
  assert.equal(trouve?.tagName, "BUTTON", "le bouton est un <button>")
  return trouve as unknown as HTMLButtonElement
}
/** Aucun nom de Kilo ni de l'éditeur, aucune clé brute, rien du forfait ni de l'usage. */
const propre = () =>
  assert.doesNotMatch(host.textContent ?? "", /kilo|vs ?codium|vs code|kua\.compte|forfait|usage|\$/i)
const deconnecte = () => {
  assert.equal(lire("compte-titre"), TITRE)
  assert.equal(lire("compte-absent"), ABSENT)
  assert.equal(un("compte-deconnecter"), undefined, "pas de bouton")
  assert.equal(un("compte-courriel"), undefined, "pas d'adresse")
  propre()
}

const modele = {
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: { kua: { id: "kua", name: "Kua", models: { "qwen/zorglub-9": { id: "qwen/zorglub-9", name: "Zorglub 9" } } } },
  connected: ["kua"],
  defaults: { kua: "qwen/zorglub-9" },
  defaultSelection: { providerID: "kua", modelID: "qwen/zorglub-9" },
  authMethods: {},
  authStates: {},
}
/** Le moteur est prêt et a ses modèles. */
const pret = async () => {
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit(modele)
  await emit({
    type: "configLoaded",
    config: { model: "kua/qwen/zorglub-9" },
    globalConfig: {},
    features: { indexing: false, sandboxControls: false, backgroundSubagents: false, speechToText: false },
  })
}
const cartes = () => [...host.querySelectorAll<HTMLElement>('[data-kua="carte-erreur"]')]

const CAS: Record<string, () => Promise<void>> = {
  adresse: async () => {
    assert.deepEqual(gestes(), [{ type: "kuaConnexion", geste: "compte" }], "la page demande l'état, une fois")
    await annoncer({ etape: "connecte", session: true, courriel: ADRESSE })
    assert.equal(lire("compte-titre"), TITRE)
    assert.equal(lire("compte-courriel"), ADRESSE)
    assert.equal(lire("compte-deconnecter"), BOUTON)
    assert.equal(un("compte-absent"), undefined)
    propre()
    bouton().click()
    await settle()
    assert.deepEqual(gestes().at(-1), { type: "kuaConnexion", geste: "deconnecter" })
    assert.equal(gestes().length, 2)
  },

  "sans-adresse": async () => {
    await annoncer({ etape: "connecte", session: true })
    assert.equal(lire("compte-titre"), TITRE)
    assert.equal(un("compte-courriel"), undefined)
    assert.equal(lire("compte-deconnecter"), BOUTON)
    assert.equal(un("compte-absent"), undefined)
  },

  "pas-connecte": async () => {
    for (const etape of ["adresse", "lien", "expire"]) {
      await annoncer({ etape, adresse: ADRESSE })
      deconnecte()
    }
  },

  "panneau-a-part": async () => {
    const decouverte = (moment: string) => {
      assert.equal(un("connexion"), undefined, `${moment} : l'écran de connexion ne couvre pas la page`)
      assert.equal(un("connexion-fond"), undefined, `${moment} : aucun fond`)
      assert.equal(un("compte")?.closest("[inert]"), null, `${moment} : la page répond`)
    }
    await annoncer({ etape: "connecte", session: true, courriel: ADRESSE })
    decouverte("connecté")
    await annoncer({ etape: "adresse", adresse: "", raison: "fermee" })
    decouverte("déconnecté")
    deconnecte()
  },

  "aucun-serveur": async () => {
    await annoncer({ etape: "connecte" })
    deconnecte()
  },

  "autre-fenetre": async () => {
    await annoncer({ etape: "connecte", session: true, courriel: ADRESSE })
    await annoncer({ etape: "adresse", adresse: "" })
    deconnecte()
    await annoncer({ etape: "connecte", session: true, courriel: ADRESSE })
    assert.equal(lire("compte-courriel"), ADRESSE, "reconnecté : l'adresse revient")
    assert.equal(lire("compte-deconnecter"), BOUTON)
    assert.equal(un("compte-absent"), undefined)
  },

  inconnue: async () => {
    const rien = () => {
      assert.equal(un("compte-deconnecter"), undefined, "pas de bouton")
      assert.equal(un("compte-absent"), undefined, "pas de phrase")
      assert.equal(un("compte-courriel"), undefined)
    }
    rien()
    await annoncer({ etape: "inconnue" })
    rien()
  },

  gestionnaire: async () => {
    await pret()
    assert.deepEqual(gestes(), [{ type: "kuaConnexion", geste: "compte" }], "le Gestionnaire suit la connexion")
    await annoncer({ etape: "connecte", session: true, courriel: ADRESSE })
    assert.equal(cartes().length, 0, "connecté, avec ses modèles : pas de carte")
    await annoncer({ etape: "adresse", adresse: "" })
    assert.equal(cartes().length, 1, "déconnecté : la carte, même si le moteur a encore ses modèles")
    assert.equal(cartes()[0]!.querySelector('[data-slot="kua-erreur-phrase"]')?.textContent?.trim(), ABSENT)
    assert.equal(cartes()[0]!.querySelector('[data-kua="reessayer"]'), null, "réessayer ne connecterait pas")
    await annoncer({ etape: "connecte", session: true, courriel: ADRESSE })
    assert.equal(cartes().length, 0, "reconnecté : la carte part")
  },

  lateral: async () => {
    await pret()
    assert.deepEqual(gestes(), [], "hors du Gestionnaire d'agents, le composeur ne demande jamais « compte »")
    await annoncer({ etape: "adresse", adresse: "" })
    assert.equal(cartes().length, 0, "le panneau a son écran")
  },
}

const cas = CAS[nom]
assert(cas, "cas inconnu")
try {
  await settle()
  await cas()
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
