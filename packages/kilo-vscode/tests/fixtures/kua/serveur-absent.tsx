// kua_change: fichier propre à Kua (M4b-2, « vitesse et panne »).
// Notre serveur est absent à l'ouverture : la carte et la demande gardée, dans le composeur réel et le vrai arbre des
// contextes, réglages compris, sous happy-dom. L'extension est jouée par `post`. Un cas par lancement (premier argument).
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

// Les minuteries répétées, tenues ici : un essai les fait battre à la main.
const minuteries = new Map<object, { ms: number; battre: () => void }>()
Object.assign(globalThis, {
  setInterval: (battre: () => void, ms: number) => {
    const id = {}
    minuteries.set(id, { ms, battre })
    return id
  },
  clearInterval: (id: object) => void minuteries.delete(id),
})

const { render } = await import("solid-js/web")
const { createSignal, Show } = await import("solid-js")
const { VSCodeProvider } = await import("../../../webview-ui/src/context/vscode")
const { ServerProvider } = await import("../../../webview-ui/src/context/server")
const { ConfigProvider } = await import("../../../webview-ui/src/context/config")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { NotificationsProvider } = await import("../../../webview-ui/src/context/notifications")
const { ProviderProvider } = await import("../../../webview-ui/src/context/provider")
const { DialogProvider } = await import("@kilocode/kilo-ui/context/dialog")
const { toaster } = await import("@kilocode/kilo-ui/toast")
const { SessionProvider, useSession } = await import("../../../webview-ui/src/context/session")
const { PromptInput } = await import("../../../webview-ui/src/components/chat/PromptInput")
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")

const messagesFugaces = { nombre: 0 }
toaster.show = (() => {
  messagesFugaces.nombre++
  return 0
}) as typeof toaster.show

const [langue, setLangue] = createSignal("fr")
const language = {
  locale: langue,
  setLocale: () => {},
  userOverride: () => "",
  t: (cle: string) => texteKua(langue(), cle) ?? cle,
}

const ref = { session: undefined as ReturnType<typeof useSession> | undefined }
const Panneau = () => {
  ref.session = useSession()
  return <PromptInput boxId="serveur-absent" />
}
const [mounted, setMounted] = createSignal(false)
const host = document.createElement("div")
document.body.append(host)
const dispose = render(
  () => (
    <Show when={mounted()}>
      <VSCodeProvider>
        <DialogProvider>
          <ServerProvider>
            <ProviderProvider>
              <ConfigProvider>
                <LanguageContext.Provider value={language as never}>
                  <NotificationsProvider>
                    <SessionProvider>
                      <IndexingProvider>
                        <MemoryProvider>
                          <SpeechToTextModelsProvider>
                            <Panneau />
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
    </Show>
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
const type = async (text: string) => {
  input().value = text
  input().dispatchEvent(new window.Event("input", { bubbles: true }) as never)
  await settle()
}
const enter = async () => {
  input().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as never)
  await settle()
}
const demander = async (text: string) => {
  await type(text)
  await enter()
}
const envois = () => sent.filter((message) => message.type === "sendMessage" || message.type === "sendCommand")
const relectures = () => sent.filter((message) => (message.type as string) === "kuaRelireModeles")
const cartes = () => [...host.querySelectorAll('[data-kua="carte-erreur"]')]
const phrase = () => cartes()[0]?.querySelector('[data-slot="kua-erreur-phrase"]')?.textContent?.trim()
const battements = () => [...minuteries.values()].filter(({ ms }) => ms === 10_000)

const DEFAUT = "qwen/zorglub-9"
const CHOISI = "qwen/zorglub-1"
const vide = (kuaPanne?: string, ecart: Record<string, unknown> = {}) => ({
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: {},
  connected: [],
  defaults: {},
  defaultSelection: { providerID: "kua", modelID: DEFAUT },
  authMethods: {},
  authStates: {},
  ...(kuaPanne ? { kuaPanne } : {}),
  ...ecart,
})
const pleine = () =>
  vide(undefined, {
    providers: {
      kua: {
        id: "kua",
        name: "Kua",
        models: { [DEFAUT]: { id: DEFAUT, name: "Zorglub 9" }, [CHOISI]: { id: CHOISI, name: "Zorglub 1" } },
      },
    },
    connected: ["kua"],
    defaults: { kua: DEFAUT },
  })
/** Les réglages, tels que l'extension les lit au moteur : sans modèle pendant la panne. */
const reglages = (modele?: string, global = false) => {
  const model = modele ? `kua/${modele}` : null
  return {
    type: "configLoaded",
    config: { model },
    globalConfig: global ? { model } : {},
    features: { indexing: false, sandboxControls: false, backgroundSubagents: false, speechToText: false },
  }
}

const connecter = () => emit({ type: "ready", serverInfo: { port: 1 } })
/** Un panneau neuf ; ni liste des modèles, ni réglages. */
const ouvrir = async (options: { recents?: string[]; deconnecte?: boolean } = {}) => {
  setMounted(false)
  await settle()
  sent.length = 0
  setMounted(true)
  await settle()
  if (!options.deconnecte) await connecter()
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit({ type: "commandsLoaded", commands: [{ name: "review-test", description: "Essai", hints: [] }] })
  const recents = (options.recents ?? []).map((modelID) => ({ providerID: "kua", modelID }))
  await emit({ type: "recentsLoaded", recents })
}
const ouvrirEnPanne = async (options?: Parameters<typeof ouvrir>[0]) => {
  await ouvrir(options)
  await emit(vide("reseau"))
  await emit(reglages())
  assert.equal(cartes().length, 1, "la carte de la panne est là")
}
const reparer = async () => {
  await emit(pleine())
  await emit(reglages(DEFAUT))
  assert.equal(cartes().length, 0, "la carte part avec la panne")
}
const session = () => {
  assert(ref.session, "session absente")
  return ref.session
}
const creer = (id: string) => {
  const date = "2026-01-01T00:00:00.000Z"
  return emit({ type: "sessionCreated", session: { id, title: id, createdAt: date, updatedAt: date } })
}
const montrer = async (id: string | undefined) => {
  session().setCurrentSessionID(id)
  await settle()
}
/** La demande est restée dans le composeur, sans rien envoyer ni rien dire d'autre que la carte. */
const gardee = (texte: string) => {
  assert.equal(input().value, texte, "la demande est dans le composeur")
  assert.equal(envois().length, 0, "rien n'est parti")
  assert.equal(messagesFugaces.nombre, 0, "aucun message fugace")
  assert.equal(phrase(), "Vérifie ta connexion. Ta demande est gardée.", "la carte dit que la demande est gardée")
}
const CONTEXTE = { id: "c1", filePath: "src/a.ts", startLine: 1, endLine: 2, text: "code-du-contexte" }

/** La liste que l'extension envoie quand elle a relu sans succès et n'en garde aucune. */
const echecSansListe = () => vide("acces", { ready: false, loadFailed: true, kuaEchec: true })

const CAS: Record<string, () => Promise<void>> = {
  "liste-en-echec": async () => {
    await ouvrir()
    await emit(pleine())
    await emit(reglages(DEFAUT))
    await emit({ type: "providersLoading" })
    await emit(vide(undefined, { ready: false, loadFailed: true }))
    assert.equal(cartes().length, 0, "une lecture ratée, avant la relecture : pas encore de carte")
    await emit(echecSansListe())
    assert.equal(cartes().length, 1, "l'extension dit la panne : la carte")
    assert.equal(phrase(), "Le service ne répond pas comme prévu.")
    assert.equal(battements().length, 1, "et sa redemande")
    battements()[0]!.battre()
    assert.equal(relectures().length, 1)
    await emit(pleine())
    assert.equal(cartes().length, 0, "la liste relue : la carte part, le modèle est là")
    assert.equal(battements().length, 0)
  },

  "reglages-jamais-lus": async () => {
    await ouvrir()
    await emit(pleine())
    assert.equal(cartes().length, 0, "les réglages sont en chemin : pas de carte")
    await emit({ ...pleine(), kuaPanne: "acces", kuaEchec: true })
    assert.equal(cartes().length, 1, "l'extension dit la panne : la carte, réglages jamais lus")
    assert.equal(battements().length, 1, "et sa redemande")
    await emit(pleine())
    assert.equal(cartes().length, 1, "toujours sans réglages : la carte reste")
    await emit(reglages(DEFAUT))
    assert.equal(cartes().length, 0, "les réglages lus : la carte part, le modèle est là")
  },

  "ouverture-normale": async () => {
    await ouvrir()
    for (const liste of [{ type: "providersLoading" }, pleine(), { ...pleine(), kuaPanne: "acces" }, pleine()]) {
      await emit(liste)
      assert.equal(cartes().length, 0, "avant les réglages : pas de carte")
    }
    await emit(reglages(DEFAUT))
    assert.equal(cartes().length, 0, "tout est là : pas de carte")
    assert.equal(relectures().length, 0)
  },

  carte: async () => {
    await ouvrir()
    assert.equal(cartes().length, 0, "pas de carte avant la liste")
    await emit(vide("reseau"))
    assert.equal(cartes().length, 0, "pas de carte avant les réglages")
    await emit(reglages())
    assert.equal(cartes().length, 1, "une carte, une fois tout reçu")
    const carte = cartes()[0]!
    assert.equal(carte.getAttribute("role"), "alert")
    assert.equal(carte.getAttribute("data-cas"), "sans-modeles")
    const titre = () => cartes()[0]?.querySelector('[data-slot="kua-erreur-titre"]')?.textContent?.trim()
    assert.equal(titre(), "Kua ne joint pas ses modèles")
    assert(carte.querySelector('svg[data-kua="refuse"]'), "pictogramme Refusé absent")
    assert.equal(phrase(), "Vérifie ta connexion.", "aucune demande gardée : la phrase ne le dit pas")
    const composeur = host.querySelector(".prompt-input-container")!
    assert(!composeur.contains(carte), "la carte n'est pas dans le composeur")
    assert(carte.compareDocumentPosition(composeur) & 4, "la carte est au-dessus du composeur")

    await emit(vide("acces"))
    assert.equal(phrase(), "Le service ne répond pas comme prévu.")
    setLangue("en")
    await settle()
    assert.equal(titre(), "Kua can't reach its models")
    assert.equal(phrase(), "The service isn't responding as expected.")
    await emit(vide("reseau"))
    assert.equal(phrase(), "Check your connection.")

    await emit({ type: "connectionState", state: "disconnected" })
    assert.equal(cartes().length, 0, "moteur déconnecté : pas de carte")
    await connecter()
    assert.equal(cartes().length, 1, "moteur revenu : la carte aussi")

    await ouvrir({ deconnecte: true })
    await emit(vide("reseau"))
    await emit(reglages())
    assert.equal(cartes().length, 0, "moteur jamais connecté : pas de carte")
    await ouvrir()
    await emit(vide("reseau", { ready: false, loadFailed: true }))
    await emit(reglages())
    assert.equal(cartes().length, 0, "la liste n'a pas pu être lue au moteur : une autre panne")
    await ouvrir()
    await emit(pleine())
    await emit(reglages(DEFAUT))
    assert.equal(cartes().length, 0, "des modèles : pas de carte")
  },

  "sans-defaut": async () => {
    await ouvrir()
    await emit(reglages())
    await emit(pleine())
    assert.equal(cartes().length, 0, "aucune raison de panne : les réglages arrivent")
    await emit({ ...pleine(), kuaPanne: "connexion" })
    assert.equal(cartes().length, 0, "pas connecté : l'écran de connexion, pas la carte")
    await emit({ ...pleine(), kuaPanne: "acces" })
    assert.equal(cartes().length, 1, "la carte, avec Réessayer")
    assert.equal(battements().length, 1, "et sa redemande")
    await reparer()
    await emit({ ...pleine(), kuaPanne: "acces" })
    assert.equal(cartes().length, 0, "le modèle est là : pas de carte, quelle que soit la raison")
  },

  conversation: async () => {
    await ouvrirEnPanne()
    await creer("ses_a")
    await montrer("ses_a")
    assert.equal(cartes().length, 1, "la carte est aussi dans la conversation")
    // La carte de la connexion perdue (kua/carte-connexion.tsx) est alors dans le fil.
    await emit({ type: "sessionStatus", sessionID: "ses_a", status: "offline", message: "brut" })
    assert.equal(cartes().length, 0, "jamais deux cartes de panne")
    await emit({ type: "sessionStatus", sessionID: "ses_a", status: "idle" })
    assert.equal(cartes().length, 1, "la carte revient")
  },

  reessayer: async () => {
    await ouvrirEnPanne()
    const boutons = [...cartes()[0]!.querySelectorAll("button")]
    assert.equal(boutons.length, 1, "un seul bouton")
    assert.equal(boutons[0]!.textContent?.trim(), "Réessayer")
    assert.equal(boutons[0]!.getAttribute("data-kua"), "reessayer")
    assert.equal(boutons[0]!.getAttribute("data-variante"), "principal")
    assert.equal(relectures().length, 0, "la carte ne demande rien en arrivant")
    boutons[0]!.click()
    await settle()
    assert.deepEqual(relectures(), [{ type: "kuaRelireModeles" }], "un clic, une relecture")
    assert.equal(battements().length, 1, "une minuterie de 10 s")
    battements()[0]!.battre()
    battements()[0]!.battre()
    assert.equal(relectures().length, 3, "une relecture par battement")
    await emit(vide("acces"))
    assert.equal(battements().length, 1, "une nouvelle raison n'ajoute pas de minuterie")
    await reparer()
    assert.equal(battements().length, 0, "la carte partie, plus rien ne bat")
    assert.equal(relectures().length, 3)
    await emit(vide("reseau"))
    assert.equal(battements().length, 1, "nouvelle panne : la relecture reprend")
    setMounted(false)
    await settle()
    assert.equal(battements().length, 0, "panneau fermé : plus rien ne bat")
  },

  gardee: async () => {
    await ouvrirEnPanne()
    await demander("Bonjour")
    gardee("Bonjour")
    await enter()
    gardee("Bonjour")
    await reparer()
    assert.equal(envois().length, 1, "elle part seule, une fois")
    const envoi = envois()[0]
    assert(envoi?.type === "sendMessage")
    assert.deepEqual([envoi.text, envoi.providerID, envoi.modelID], ["Bonjour", "kua", DEFAUT])
    assert.equal(input().value, "", "le composeur est vidé")
    await reparer()
    assert.equal(envois().length, 1, "une nouvelle lecture ne la renvoie pas")
  },

  "reglages-dabord": async () => {
    await ouvrirEnPanne()
    await demander("Bonjour")
    await emit(reglages(DEFAUT))
    gardee("Bonjour")
    await emit(pleine())
    assert.equal(cartes().length, 0)
    assert.equal(envois().length, 1, "elle part quand la liste arrive")
  },

  "liste-dabord": async () => {
    await ouvrirEnPanne({ recents: [DEFAUT] })
    await demander("Bonjour")
    await emit(pleine())
    assert.equal(envois().length, 0, "elle attend les réglages, même si le dernier modèle employé est revenu")
    assert.equal(input().value, "Bonjour")
    await emit(reglages(CHOISI, true))
    assert.equal(envois().length, 1, "elle part quand les réglages arrivent")
    const envoi = envois()[0]
    assert(envoi?.type === "sendMessage")
    assert.equal(envoi.modelID, CHOISI, "le modèle choisi dans les réglages, pas le dernier employé")
  },

  retenue: async () => {
    await ouvrir()
    await emit({
      type: "setChatBoxMessage",
      text: "Regarde",
      images: [{ mime: "image/png", dataUrl: "data:image/png;base64,AAAA", filename: "vue.png" }],
    })
    await emit({ type: "appendChatContext", context: CONTEXTE })
    await enter()
    assert.equal(input().value, "", "retenue : le composeur est vide")
    await emit(vide("reseau"))
    await emit(reglages())
    gardee("Regarde")
    await reparer()
    assert.equal(envois().length, 1, "elle part seule, une fois")
    const envoi = envois()[0]
    assert(envoi?.type === "sendMessage")
    assert(envoi.text.includes("Regarde") && envoi.text.includes(CONTEXTE.text), "le texte et le contexte")
    assert.deepEqual(envoi.files?.map(({ filename }) => filename), ["vue.png"], "l'image")
  },

  retenues: async () => {
    await ouvrir()
    await demander("Premier")
    await demander("Second")
    await type("Brouillon")
    await emit(vide("reseau"))
    await emit(reglages())
    const attendu = "Premier\n\nSecond\n\nBrouillon"
    assert.equal(input().value, attendu, "rien n'est perdu, dans l'ordre")
    assert.equal(messagesFugaces.nombre, 0, "aucun message fugace")
    await reparer()
    assert.equal(envois().length, 0, "rien ne part seul")
    assert.equal(input().value, attendu)
  },

  modifiee: async () => {
    await ouvrirEnPanne()
    await demander("Bonjour")
    gardee("Bonjour")
    await type("Bonjour, en fait")
    assert.equal(phrase(), "Vérifie ta connexion.", "changée : la carte ne la dit plus gardée")
    await reparer()
    assert.equal(envois().length, 0, "un texte changé ne part pas seul")
    assert.equal(input().value, "Bonjour, en fait")

    await emit(vide("reseau"))
    await emit(reglages())
    await enter()
    gardee("Bonjour, en fait")
    await emit({ type: "appendChatContext", context: CONTEXTE })
    await reparer()
    assert.equal(envois().length, 0, "un contexte ajouté : elle ne part pas seule")
    await enter()
    assert.equal(envois().length, 1, "elle part à la main")
  },

  "autre-conversation": async () => {
    await ouvrirEnPanne()
    await creer("ses_a")
    await creer("ses_b")
    await montrer("ses_a")
    await demander("Bonjour")
    gardee("Bonjour")
    await montrer("ses_b")
    assert.equal(phrase(), "Vérifie ta connexion.", "la demande gardée n'est pas de cette conversation")
    await reparer()
    assert.equal(envois().length, 0, "rien ne part dans une autre conversation")
    await montrer("ses_a")
    await reparer()
    assert.equal(input().value, "Bonjour", "elle est restée en brouillon")
    assert.equal(envois().length, 0, "et ne part pas toute seule plus tard")
  },

  commande: async () => {
    await ouvrirEnPanne()
    await demander("/review-test arguments")
    gardee("/review-test arguments")
    await reparer()
    assert.equal(envois().length, 1)
    const envoi = envois()[0]
    assert(envoi?.type === "sendCommand")
    assert.deepEqual([envoi.command, envoi.arguments], ["review-test", "arguments"])
  },

  objectif: async () => {
    await ouvrirEnPanne()
    await demander("/goal")
    await demander("Finir le menu")
    gardee("Finir le menu")
    await reparer()
    assert.equal(envois().length, 0, "un objectif ne part pas seul")
    assert.equal(input().value, "Finir le menu")
    await enter()
    const envoi = envois()[0]
    assert(envoi?.type === "sendCommand")
    assert.equal(envoi.command, "goal")
  },

  tache: async () => {
    await ouvrirEnPanne()
    await emit({ type: "triggerTask", text: "Explique ce code" })
    gardee("Explique ce code")
    await reparer()
    assert.equal(envois().length, 1, "elle part seule, une fois")
  },

  // Ouvrir Kua par « Expliquer » : la tâche arrive avant le moteur, la liste et les réglages.
  "tache-tot": async () => {
    const TACHE = { type: "triggerTask", text: "Explique ce code", injectedTitle: "Titre" }
    for (const deconnecte of [true, false]) {
      await ouvrir({ deconnecte })
      await emit(TACHE)
      assert.equal(envois().length, 0, "rien ne part avant la liste")
      assert.equal(messagesFugaces.nombre, 0, "aucun message fugace avant la liste")
      if (deconnecte) await connecter()
      await emit(vide("reseau"))
      await emit(reglages())
      gardee(TACHE.text)
      await reparer()
      assert.equal(envois().length, 1, "serveur revenu : elle part seule, une fois")
    }
  },
  "tache-tot-presente": async () => {
    const TACHE = { type: "triggerTask", text: "Explique ce code", injectedTitle: "Titre" }
    for (const deconnecte of [true, false]) {
      await ouvrir({ deconnecte })
      await emit(TACHE)
      if (deconnecte) await connecter()
      await emit(pleine())
      assert.equal(envois().length, 0, "elle attend aussi les réglages")
      await emit(reglages(DEFAUT))
      const [envoi, ...autres] = envois() as unknown as Record<string, unknown>[]
      assert.equal(autres.length, 0, "une seule fois")
      assert.equal(envoi?.text, TACHE.text)
      assert.equal(envoi?.modelID, DEFAUT, "sur le modèle des réglages")
      assert.equal(input().value, "", "rien ne reste dans le composeur")
      assert.equal(messagesFugaces.nombre, 0, "aucun message fugace")
    }
  },
}

const cas =CAS[process.argv[2] ?? ""]
assert(cas, "cas inconnu")
try {
  await cas()
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
