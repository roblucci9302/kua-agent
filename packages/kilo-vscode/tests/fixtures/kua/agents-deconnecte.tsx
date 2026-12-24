// kua_change: fichier propre à Kua (M6b-3, « la fenêtre à plusieurs agents, déconnectée »).
// Le vrai composeur et le vrai dialogue « Nouvelle tâche » dans l'arbre des contextes du Gestionnaire d'agents, sous
// happy-dom. L'extension est jouée par `post`. Un cas par lancement (premier argument), une langue (second).
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { WebviewMessage } from "../../../webview-ui/src/types/messages"

const window = new Window({ url: "http://localhost" })
Object.defineProperty(window, "origin", { value: window.location.origin })
Object.defineProperty(window.document, "hasFocus", { value: () => true })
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
  NodeFilter: window.NodeFilter,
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
const { DialogProvider, useDialog } = await import("@kilocode/kilo-ui/context/dialog")
const { SessionProvider, useSession } = await import("../../../webview-ui/src/context/session")
const { PromptInput } = await import("../../../webview-ui/src/components/chat/PromptInput")
const { NewWorktreeDialog } = await import("../../../webview-ui/agent-manager/NewWorktreeDialog")
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { WorktreeModeProvider } = await import("../../../webview-ui/src/context/worktree-mode")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")

const nom = process.argv[2] ?? ""
const langue = process.argv[3] ?? "fr"
const dans = (fr: string, en: string) => (langue === "fr" ? fr : en)
const language = {
  locale: () => langue,
  setLocale: () => {},
  userOverride: () => "",
  t: (cle: string) => texteKua(langue, cle) ?? cle,
}

const ref = {
  session: undefined as ReturnType<typeof useSession> | undefined,
  dialogue: undefined as ReturnType<typeof useDialog> | undefined,
}
const Panneau = () => {
  ref.session = useSession()
  ref.dialogue = useDialog()
  return <PromptInput boxId="agents-deconnecte" />
}
const host = document.createElement("div")
document.body.append(host)
const dispose = render(
  () => (
    <VSCodeProvider>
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
                          <Show when={nom !== "lateral"} fallback={<Panneau />}>
                            <WorktreeModeProvider>
                              <Panneau />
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
const input = () => {
  const element = host.querySelector<HTMLTextAreaElement>("textarea.prompt-input")
  assert(element, "composeur absent")
  return element
}
const ecrire = async (champ: HTMLTextAreaElement, texte: string) => {
  champ.value = texte
  champ.dispatchEvent(new window.Event("input", { bubbles: true }) as never)
  await settle()
}
const entrer = async (champ: HTMLTextAreaElement, touches: Record<string, boolean> = {}) => {
  champ.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...touches }) as never)
  await settle()
}
const enter = () => entrer(input())
const demander = async (texte: string) => {
  await ecrire(input(), texte)
  await enter()
}
/** Tout ce qui ferait partir un travail au moteur. */
const envois = () =>
  sent.filter((message) =>
    ["sendMessage", "sendCommand", "resumeSession", "agentManager.createMultiVersion"].includes(message.type),
  )
const comptes = () => sent.filter((message) => message.type === "kuaConnexion")
const cartes = () => [...host.querySelectorAll('[data-kua="carte-erreur"]')]
const lire = (slot: string) => cartes()[0]?.querySelector(`[data-slot="${slot}"]`)?.textContent?.trim()

const MODELE = "qwen/zorglub-9"
const vide = (kuaPanne?: string) => ({
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: {},
  connected: [],
  defaults: {},
  defaultSelection: { providerID: "kua", modelID: MODELE },
  authMethods: {},
  authStates: {},
  ...(kuaPanne ? { kuaPanne } : {}),
})
const pleine = () => ({
  ...vide(),
  providers: { kua: { id: "kua", name: "Kua", models: { [MODELE]: { id: MODELE, name: "Zorglub 9" } } } },
  connected: ["kua"],
  defaults: { kua: MODELE },
})
const reglages = (modele?: string) => ({
  type: "configLoaded",
  config: { model: modele ? `kua/${modele}` : null },
  globalConfig: {},
  features: { indexing: false, sandboxControls: false, backgroundSubagents: false, speechToText: false },
})
const annoncer = (etat: Record<string, unknown>) => emit({ type: "kuaConnexionEtat", etat, langue, ecran: false })
const connecter = () => annoncer({ etape: "connecte", session: true })
const deconnecter = () => annoncer({ etape: "adresse", adresse: "" })
/** Le moteur est là ; ni liste des modèles, ni réglages. */
const ouvrir = async () => {
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit({ type: "commandsLoaded", commands: [{ name: "review-test", description: "Essai", hints: [] }] })
  await emit({ type: "recentsLoaded", recents: [] })
}
const modeles = async () => {
  await emit(pleine())
  await emit(reglages(MODELE))
}
/** Tout est là et Kua est connecté ; puis il ne l'est plus. */
const ouvrirDeconnecte = async () => {
  await ouvrir()
  await modeles()
  await connecter()
  await deconnecter()
  sent.length = 0
}

const TITRE = dans("Tu n'es pas connecté", "You're signed out")
const PHRASE = dans("Connecte-toi dans le panneau de l'agent.", "Sign in from the agent panel.")
const GARDEE = dans("Ta demande est gardée.", "Your request is kept.")
const AVIS = `${TITRE}. ${PHRASE}`

/** La demande est restée dans le composeur, rien n'est parti, et la carte le dit. */
const retenue = (texte: string) => {
  assert.equal(envois().length, 0, "rien n'est parti")
  assert.equal(input().value, texte, "la demande est dans le composeur")
  assert.equal(cartes().length, 1, "une carte")
  assert.equal(lire("kua-erreur-titre"), TITRE)
  assert.equal(lire("kua-erreur-phrase"), `${PHRASE} ${GARDEE}`)
}
/** Reconnecté, rien ne part seul ; un envoi à la main part, une fois. */
const reconnecter = async (texte: string) => {
  await connecter()
  await modeles()
  assert.equal(envois().length, 0, "rien ne part seul à la reconnexion")
  assert.equal(input().value, texte, "la demande est toujours là")
  assert.equal(cartes().length, 0, "la carte part")
  await enter()
  assert.equal(envois().length, 1, "un envoi à la main part, une fois")
  assert.equal(input().value, "", "le composeur est vidé")
}

const CONTEXTE = { id: "c1", filePath: "src/a.ts", startLine: 1, endLine: 2, text: "code-du-contexte" }
const IMAGE = { mime: "image/png", dataUrl: "data:image/png;base64,AAAA", filename: "vue.png" }

const titreDialogue = () => document.querySelector<HTMLTextAreaElement>(".am-nv-dialog textarea")
const avis = () => document.querySelector('[data-kua="dialogue-deconnecte"]')?.textContent?.trim()
/** Le dialogue demande à se fermer par `onClose` ; son retrait du document suit une animation. */
const fermetures: true[] = []
const ouvrirDialogue = async () => {
  const { dialogue } = ref
  assert(dialogue, "contexte des dialogues absent")
  const avant = comptes().length
  dialogue.show(() => (
    <NewWorktreeDialog
      mode={{ register: () => () => {}, dispatch: () => false }}
      onClose={() => {
        fermetures.push(true)
        dialogue.close()
      }}
    />
  ))
  await settle()
  // Comme l'extension (compte-panneau.ts, `suivre`) : chaque « compte » reçoit aussitôt l'état du moment.
  assert.equal(comptes().length, avant + 1, "le dialogue demande l'état de la connexion")
  await deconnecter()
}
const champDialogue = () => {
  const champ = titreDialogue()
  assert(champ, "le dialogue est ouvert")
  return champ
}
const valider = async () => {
  const bouton = document.querySelector<HTMLButtonElement>(".am-nv-submit")
  assert(bouton, "bouton du dialogue absent")
  bouton.click()
  await settle()
}

const CAS: Record<string, () => Promise<void>> = {
  gardee: async () => {
    await ouvrirDeconnecte()
    await emit({ type: "setChatBoxMessage", text: "Regarde", images: [IMAGE] })
    await emit({ type: "appendChatContext", context: CONTEXTE })
    await enter()
    retenue("Regarde")
    await enter()
    retenue("Regarde")
    await reconnecter("Regarde")
    const envoi = envois()[0]
    assert(envoi?.type === "sendMessage")
    assert(envoi.text.includes("Regarde") && envoi.text.includes(CONTEXTE.text), "le texte et le contexte")
    assert.deepEqual(envoi.files?.map(({ filename }) => filename), [IMAGE.filename], "l'image")
  },

  commande: async () => {
    await ouvrirDeconnecte()
    await demander("/review-test arguments")
    retenue("/review-test arguments")
    await reconnecter("/review-test arguments")
    assert.equal(envois()[0]?.type, "sendCommand")
  },

  continuer: async () => {
    await ouvrir()
    await modeles()
    await connecter()
    const date = "2026-01-01T00:00:00.000Z"
    await emit({ type: "sessionCreated", session: { id: "ses_a", title: "a", createdAt: date, updatedAt: date } })
    ref.session!.setCurrentSessionID("ses_a")
    await settle()
    const message = (id: string, role: string, suite: Record<string, unknown> = {}) => ({
      id,
      role,
      sessionID: "ses_a",
      createdAt: date,
      parts: [{ type: "text", id: `prt_${id}`, messageID: id, text: id }],
      ...suite,
    })
    await emit({
      type: "messagesLoaded",
      sessionID: "ses_a",
      messages: [message("msg_1", "user"), message("msg_2", "assistant", { parentID: "msg_1" })],
    })
    await emit({ type: "sessionStatus", sessionID: "ses_a", status: "idle" })
    assert.equal(ref.session!.canResume(), true, "le décor propose bien de continuer")
    await deconnecter()
    sent.length = 0
    await enter()
    assert.equal(envois().length, 0, "« Continuer » est retenu")
    await connecter()
    assert.equal(envois().length, 0, "et ne part pas seul à la reconnexion")
    await enter()
    assert.deepEqual(
      envois().map((envoi) => envoi.type),
      ["resumeSession"],
      "à la main, une fois",
    )
  },

  tache: async () => {
    await ouvrirDeconnecte()
    await emit({ type: "triggerTask", text: "Explique ce code" })
    retenue("Explique ce code")
    await reconnecter("Explique ce code")
  },

  // La tâche arrive avant la liste des modèles : retenue, elle revient au composeur quand la liste arrive.
  "tache-tot": async () => {
    await ouvrir()
    await deconnecter()
    sent.length = 0
    await emit({ type: "triggerTask", text: "Explique ce code" })
    assert.equal(envois().length, 0, "rien ne part avant la liste")
    await modeles()
    retenue("Explique ce code")
    await reconnecter("Explique ce code")
  },

  // Gardée pendant la panne « aucun modèle », elle devait partir seule : la déconnexion l'en empêche.
  "panne-puis-deconnecte": async () => {
    await ouvrir()
    await connecter()
    await emit(vide("reseau"))
    await emit(reglages())
    await demander("Bonjour")
    sent.length = 0
    await deconnecter()
    await modeles()
    retenue("Bonjour")
    await reconnecter("Bonjour")
  },

  // Connecté, la panne « aucun modèle » ne change pas : la demande part seule.
  "panne-connectee": async () => {
    await ouvrir()
    await connecter()
    await emit(vide("reseau"))
    await emit(reglages())
    await demander("Bonjour")
    assert.equal(envois().length, 0)
    await modeles()
    assert.equal(envois().length, 1, "elle part seule, une fois")
  },

  lateral: async () => {
    await ouvrir()
    await modeles()
    await deconnecter()
    assert.equal(comptes().length, 0, "hors du Gestionnaire d'agents, aucun message « compte »")
    assert.equal(cartes().length, 0, "le panneau a son écran")
    await demander("Bonjour")
    assert.equal(envois().length, 1, "le composeur ne change pas")
  },

  dialogue: async () => {
    await ouvrirDeconnecte()
    await ouvrirDialogue()
    await ecrire(champDialogue(), "Refais le menu")
    await valider()
    await entrer(champDialogue(), { metaKey: true })
    assert.equal(envois().length, 0, "rien n'est créé ni envoyé")
    assert.equal(champDialogue().value, "Refais le menu", "le dialogue reste ouvert avec son texte")
    assert.equal(avis(), AVIS)
    assert.equal(fermetures.length, 0, "le dialogue ne se ferme pas")
    await connecter()
    assert.equal(envois().length, 0, "rien ne part seul à la reconnexion")
    assert.equal(avis(), undefined, "l'avis part")
    await valider()
    const [envoi, ...autres] = envois()
    assert.equal(autres.length, 0, "une seule fois")
    assert(envoi?.type === "agentManager.createMultiVersion")
    assert.equal(envoi.text, "Refais le menu")
    assert.equal(fermetures.length, 1, "le dialogue se ferme")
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
