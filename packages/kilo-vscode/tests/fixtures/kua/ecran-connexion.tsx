// kua_change: fichier propre à Kua (M6a, « se connecter à Kua »).
// L'écran de connexion autour du vrai composeur, dans le vrai arbre des contextes, sous happy-dom. L'extension est jouée
// par `post`. Un cas par lancement (premier argument), une langue (second).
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
const { SessionProvider } = await import("../../../webview-ui/src/context/session")
const { PromptInput } = await import("../../../webview-ui/src/components/chat/PromptInput")
const { IndexingProvider } = await import("../../../webview-ui/src/context/indexing")
const { MemoryProvider } = await import("../../../webview-ui/src/context/memory")
const { SpeechToTextModelsProvider } = await import("../../../webview-ui/src/context/speech-to-text-models")
const { post } = await import("../../../webview-ui/src/utils/webview-message")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")
const { ConnexionKua } = await import("../../../webview-ui/src/kua/connexion")
const { WorktreeModeProvider } = await import("../../../webview-ui/src/context/worktree-mode")

const langue = process.argv[3] ?? "fr"
/** La vue ne sait sa langue qu'une fois le moteur prêt : l'écran de connexion n'attend pas, l'extension la lui dit. */
const langueDeLaVue = process.argv[2] === "gestionnaire" ? langue : langue === "fr" ? "en" : "fr"
const language = {
  locale: () => langueDeLaVue,
  setLocale: () => {},
  userOverride: () => "",
  t: (cle: string) => texteKua(langue, cle) ?? cle,
}

const [gestionnaire, setGestionnaire] = createSignal(false)
const Panneau = () => (
  <Show
    when={gestionnaire()}
    fallback={
      <ConnexionKua>
        <PromptInput boxId="connexion" />
      </ConnexionKua>
    }
  >
    <WorktreeModeProvider>
      <PromptInput boxId="gestionnaire" />
    </WorktreeModeProvider>
  </Show>
)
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
const un = (nom: string) => {
  const trouves = [...host.querySelectorAll<HTMLElement>(`[data-kua="${nom}"]`)]
  assert(trouves.length <= 1, `${nom} : ${trouves.length} fois`)
  return trouves[0]
}
const lire = (nom: string) => un(nom)?.textContent?.replace(/\s+/g, " ").trim()
const bouton = (nom: string) => {
  const trouve = un(`connexion-${nom}`)
  assert(trouve instanceof window.HTMLElement && trouve.tagName === "BUTTON", `le bouton ${nom}`)
  return trouve as unknown as HTMLButtonElement
}
const cliquer = async (nom: string) => {
  bouton(nom).click()
  await settle()
}
const champ = () => {
  const trouve = un("connexion-adresse")
  assert.equal(trouve?.tagName, "INPUT", "le champ est un <input>")
  return trouve as unknown as HTMLInputElement
}
const saisir = async (texte: string) => {
  champ().value = texte
  champ().dispatchEvent(new window.Event("input", { bubbles: true }) as never)
  await settle()
}
const inerte = () => input().closest("[inert]") !== null
const gestes = () => sent.filter((message) => message.type === "kuaConnexion")
const cartes = () => [...host.querySelectorAll('[data-kua="carte-erreur"]')]

const ADRESSE = "invitee@exemple.test"
const annoncer = (etat: Record<string, unknown>) => emit({ type: "kuaConnexionEtat", etat, langue, ecran: true })
const reperes = () =>
  [...host.querySelectorAll('[data-kua="connexion"] [data-kua]')].map((element) => element.getAttribute("data-kua"))
/** L'écran est là, seul, à cette étape, par-dessus des vues montées et inertes. */
const ecranA = (etape: string, titre: Record<string, string>) => {
  const ecran = un("connexion")
  assert(ecran, "l'écran est là")
  assert.equal(ecran.getAttribute("data-etape"), etape)
  assert.equal(ecran.closest("[inert]"), null, "l'écran n'est pas sous l'inertie")
  assert(!ecran.contains(input()), "le composeur n'est pas dans l'écran")
  assert.equal(inerte(), true, "les vues sont inertes")
  assert.equal(lire("connexion-titre"), titre[langue])
  assert.doesNotMatch(ecran.textContent ?? "", /kilo|vs ?codium|vs code|github|google|kua\.connexion/i)
  return ecran
}
const TITRES = {
  adresse: { fr: "Connecte-toi à Kua", en: "Sign in to Kua" },
  lien: { fr: "Regarde ta boîte mail", en: "Check your inbox" },
  expire: { fr: "Ce lien a expiré", en: "This link has expired" },
}
const dit = (fr: string, en: string) => assert.ok(lire("connexion")?.includes(langue === "fr" ? fr : en), `« ${fr} » : ${lire("connexion")}`)
const ouvrir = async () => {
  setMounted(true)
  await settle()
}
const vide = (kuaPanne: string) => ({
  type: "providersLoaded",
  ready: true,
  organizationId: null,
  providers: {},
  connected: [],
  defaults: {},
  defaultSelection: { providerID: "kua", modelID: "qwen/zorglub-9" },
  authMethods: {},
  authStates: {},
  kuaPanne,
})
const sansModele = async (kuaPanne: string) => {
  await emit({ type: "ready", serverInfo: { port: 1 } })
  await emit({ type: "agentsLoaded", agents: [{ name: "code" }], defaultAgent: "code" })
  await emit(vide(kuaPanne))
  await emit({
    type: "configLoaded",
    config: { model: null },
    globalConfig: {},
    features: { indexing: false, sandboxControls: false, backgroundSubagents: false, speechToText: false },
  })
}

const CAS: Record<string, () => Promise<void>> = {
  inconnu: async () => {
    await ouvrir()
    assert.equal(un("connexion"), undefined, "pas d'écran tant que Kua ne sait pas")
    assert.equal(inerte(), true, "le chat est inerte dès le premier affichage")
    assert(un("connexion-fond"), "un fond neutre couvre les vues")
    assert.equal(lire("connexion-fond"), "", "sans aucun texte")
    assert.deepEqual(gestes(), [{ type: "kuaConnexion", geste: "etat" }], "le panneau demande l'état, une fois")
    await annoncer({ etape: "inconnue" })
    assert.equal(un("connexion"), undefined)
    assert.equal(inerte(), true)
    await annoncer({ etape: "connecte" })
    assert.equal(un("connexion"), undefined, "connecté, l'écran n'a jamais paru")
    assert.equal(un("connexion-fond"), undefined)
    assert.equal(inerte(), false, "le chat est utilisable")
  },

  adresse: async () => {
    await ouvrir()
    await annoncer({ etape: "adresse", adresse: "" })
    ecranA("adresse", TITRES.adresse)
    assert.deepEqual(reperes(), ["connexion-titre", "connexion-adresse", "connexion-envoyer"])
    assert.equal(lire("connexion-envoyer"), langue === "fr" ? "Recevoir un lien de connexion" : "Get a sign-in link")
    dit("Kua s'ouvre sur invitation.", "Kua is invite-only.")
    const etiquette = host.querySelector<HTMLLabelElement>(`label[for="${champ().id}"]`)
    assert.equal(etiquette?.textContent?.trim(), langue === "fr" ? "Adresse e-mail" : "Email address")
    await saisir(ADRESSE)
    await cliquer("envoyer")
    assert.deepEqual(gestes().at(-1), { type: "kuaConnexion", geste: "envoyer", adresse: ADRESSE })
    assert.equal(un("connexion")?.getAttribute("data-etape"), "adresse", "le clic ne change pas l'étape")
    await annoncer({ etape: "adresse", adresse: ADRESSE, occupe: true })
    assert.equal(bouton("envoyer").disabled, true, "occupé")
    assert.equal(champ().value, ADRESSE)
  },

  erreurs: async () => {
    await ouvrir()
    await annoncer({ etape: "adresse", adresse: "" })
    await saisir("invitee@")
    await annoncer({ etape: "adresse", adresse: "invitee@", erreur: "adresse" })
    assert.equal(un("connexion-erreur")?.getAttribute("data-cause"), "adresse")
    assert.equal(lire("connexion-erreur"), langue === "fr" ? "Cette adresse e-mail est mal écrite." : "This email address isn't valid.")
    assert.equal(champ().getAttribute("aria-invalid"), "true")
    assert.equal(champ().getAttribute("aria-describedby"), un("connexion-erreur")?.id)
    assert(champ().compareDocumentPosition(un("connexion-erreur") as never) & 4, "l'erreur est sous le champ")
    assert.equal(champ().value, "invitee@", "la saisie est gardée")
    await saisir(`${ADRESSE}x`)
    await annoncer({ etape: "adresse", adresse: ADRESSE, erreur: "serveur" })
    assert.equal(un("connexion-erreur")?.getAttribute("data-cause"), "serveur")
    assert.equal(
      lire("connexion-erreur"),
      langue === "fr"
        ? "Kua ne joint pas son serveur. Vérifie ta connexion, puis réessaie."
        : "Kua can't reach its server. Check your connection, then try again.",
    )
    assert.equal(champ().value, `${ADRESSE}x`, "ce que l'utilisateur tape n'est jamais réécrit")
    assert.equal(bouton("envoyer").disabled, false)
    await annoncer({ etape: "adresse", adresse: ADRESSE })
    assert.equal(un("connexion-erreur"), undefined)
  },

  fermee: async () => {
    const phrase = langue === "fr" ? "Ta session est fermée. Reconnecte-toi." : "Your session has ended. Sign in again."
    await ouvrir()
    await annoncer({ etape: "connecte", session: true, courriel: ADRESSE })
    await type("Un brouillon à garder")
    await annoncer({ etape: "adresse", adresse: "", raison: "fermee" })
    ecranA("adresse", TITRES.adresse)
    assert.deepEqual(reperes(), ["connexion-titre", "connexion-raison", "connexion-adresse", "connexion-envoyer"])
    assert.equal(lire("connexion-raison"), phrase)
    assert.equal(un("connexion-raison")?.getAttribute("role"), "status", "un lecteur d'écran l'annonce")
    assert.equal(un("connexion-erreur"), undefined, "ce n'est pas une erreur de saisie")
    assert.equal(champ().value, "", "le champ est vide")
    assert.equal(input().value, "Un brouillon à garder")
    await annoncer({ etape: "adresse", adresse: "" })
    assert.equal(un("connexion-raison"), undefined, "déconnecté par l'utilisateur, rien à expliquer")
  },

  lien: async () => {
    await ouvrir()
    await annoncer({ etape: "lien", adresse: ADRESSE })
    ecranA("lien", TITRES.lien)
    assert.deepEqual(reperes(), ["connexion-titre", "connexion-destinataire", "connexion-renvoyer", "connexion-changer"])
    assert.equal(lire("connexion-destinataire"), ADRESSE)
    dit("Si cette adresse est invitée, un lien arrive à", "If this address is invited, a link is on its way to")
    dit("Ouvre le lien sur cet ordinateur.", "Open the link on this computer.")
    dit("Le lien reste valable 15 minutes.", "The link stays valid for 15 minutes.")
    assert.equal(bouton("renvoyer").textContent?.trim(), langue === "fr" ? "Renvoyer le lien" : "Resend the link")
    assert.equal(bouton("changer").textContent?.trim(), langue === "fr" ? "Changer d'adresse" : "Use another address")
    await cliquer("renvoyer")
    await cliquer("changer")
    assert.deepEqual(gestes().slice(1), [
      { type: "kuaConnexion", geste: "renvoyer" },
      { type: "kuaConnexion", geste: "changer" },
    ])
    await annoncer({ etape: "lien", adresse: ADRESSE, occupe: true })
    assert.deepEqual([bouton("renvoyer").disabled, bouton("changer").disabled], [true, true])

    await annoncer({ etape: "lien", adresse: ADRESSE, erreur: "serveur", reessayer: true })
    assert.equal(un("connexion-erreur")?.getAttribute("data-cause"), "serveur")
    await cliquer("reessayer")
    assert.deepEqual(gestes().at(-1), { type: "kuaConnexion", geste: "reessayer" })

    await annoncer({ etape: "adresse", adresse: ADRESSE })
    assert.equal(champ().value, ADRESSE, "le champ revient prérempli")
  },

  expire: async () => {
    await ouvrir()
    await annoncer({ etape: "expire", adresse: ADRESSE })
    ecranA("expire", TITRES.expire)
    assert.deepEqual(reperes(), ["connexion-titre", "connexion-destinataire", "connexion-renvoyer", "connexion-changer"])
    assert.equal(lire("connexion-destinataire"), ADRESSE)
    dit("ne sert qu'une fois", "works only once")
    await cliquer("renvoyer")
    assert.deepEqual(gestes().at(-1), { type: "kuaConnexion", geste: "renvoyer" })
    await annoncer({ etape: "expire", adresse: ADRESSE, erreur: "serveur" })
    assert.equal(un("connexion-erreur")?.getAttribute("data-cause"), "serveur")
  },

  bloque: async () => {
    const vraie = Date.now
    const horloge = { maintenant: vraie() }
    Date.now = () => horloge.maintenant
    await ouvrir()
    for (const etape of ["lien", "expire"]) {
      await annoncer({ etape, adresse: ADRESSE, renvoiLe: horloge.maintenant + 12 * 60_000 - 1 })
      assert.equal(bouton("renvoyer").disabled, true, "bloqué")
      assert.equal(lire("connexion-renvoyer"), langue === "fr" ? "Renvoyer le lien dans 12 min" : "Resend the link in 12 min")
      assert.equal(bouton("changer").disabled, false)
    }
    const battre = async (ms: number) => {
      horloge.maintenant += ms
      for (const { battre } of [...minuteries.values()]) battre()
      await settle()
    }
    await battre(11 * 60_000)
    assert.equal(lire("connexion-renvoyer"), langue === "fr" ? "Renvoyer le lien dans 1 min" : "Resend the link in 1 min")
    await battre(60_000)
    assert.equal(bouton("renvoyer").disabled, false, "rouvert seul")
    assert.equal(lire("connexion-renvoyer"), langue === "fr" ? "Renvoyer le lien" : "Resend the link")
    Date.now = vraie
  },

  brouillon: async () => {
    await ouvrir()
    await annoncer({ etape: "connecte" })
    await type("Un brouillon à garder")
    const composeur = input()
    for (const etape of ["adresse", "lien", "expire"]) {
      await annoncer({ etape, adresse: ADRESSE })
      assert.equal(input(), composeur, "le même composeur, jamais remonté")
      assert.equal(inerte(), true)
    }
    await annoncer({ etape: "connecte" })
    assert.equal(input(), composeur)
    assert.equal(input().value, "Un brouillon à garder")
    assert.equal(inerte(), false)
  },

  clavier: async () => {
    await ouvrir()
    await annoncer({ etape: "adresse", adresse: "" })
    assert.equal(document.activeElement, champ(), "le champ prend le clavier")
    await annoncer({ etape: "lien", adresse: ADRESSE })
    assert.equal(document.activeElement, un("connexion-titre"), "l'étape suivante est annoncée par son titre")
    await annoncer({ etape: "connecte" })
    await new Promise((fin) => setTimeout(fin, 100))
    assert.equal(document.activeElement, input(), "connecté, le composeur prend le clavier")
  },

  "sans-modeles": async () => {
    await ouvrir()
    await annoncer({ etape: "adresse", adresse: "" })
    await sansModele("connexion")
    assert.equal(cartes().length, 0, "pas de carte pendant la connexion")
    await annoncer({ etape: "connecte" })
    assert.equal(cartes().length, 0, "ni pendant la lecture de la liste")
    await emit(vide("reseau"))
    assert.equal(cartes().length, 1, "une autre raison : la carte paraît")
  },

  gestionnaire: async () => {
    setGestionnaire(true)
    await ouvrir()
    await sansModele("connexion")
    assert.equal(un("connexion"), undefined, "pas d'écran dans le Gestionnaire d'agents")
    assert.equal(cartes().length, 1, "il garde sa carte")
    assert.equal(
      cartes()[0]!.querySelector('[data-slot="kua-erreur-phrase"]')?.textContent?.trim(),
      langue === "fr" ? "Connecte-toi dans le panneau de l'agent." : "Sign in from the agent panel.",
    )
  },
}

const cas = CAS[process.argv[2] ?? ""]
assert(cas, "cas inconnu")
try {
  await cas()
} finally {
  dispose()
  await window.happyDOM.cancelAsync()
  await window.happyDOM.close()
}

process.exit(0)
