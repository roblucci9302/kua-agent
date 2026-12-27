// kua_change: décor propre à Kua (M4b-2), sans essai : le vrai accès à notre serveur (src/kua/acces.ts) entre un faux
// serveur de Kua et un faux moteur, tous deux sur cette machine, et un vrai KiloProvider branché sur un faux accès.
import { creerAcces } from "../../../src/kua/acces"
import { coffreDuMac, poserAcces } from "./decor-coffre"

// Le double de vscode vient du préchargement commun (tests/setup/vscode-mock.ts).
const { KiloProvider } = await import("../../../src/KiloProvider")

export const JETON = `jeton-d-essai-${crypto.randomUUID()}`
/** Le jeton tel que les essais l'affichent s'ils échouent : même factice, il n'entre pas dans un journal. */
export const MASQUE = "<jeton>"
const masquer = (texte: string) => texte.replaceAll(JETON, MASQUE)
const MOT_DE_PASSE = "mot-de-passe-d-essai"
export const AUTORISATION = `Basic ${btoa(`kilo:${MOT_DE_PASSE}`)}`

export const annonce = (ecart: Record<string, unknown> = {}) => ({
  fournisseur: "qwen",
  format: "chat",
  modele: "zorglub-9",
  nom: "Zorglub 9",
  role: "fort",
  sortieMax: 32_000,
  contexte: 300_000,
  outils: true,
  images: false,
  pdf: false,
  temperature: true,
  vitesse: 1,
  ...ecart,
})
/** Les fournisseurs d'un moteur pourvu. */
export const POURVU = { all: [], connected: ["kua"], default: {} }
export const liste = (...modeles: unknown[]) => JSON.stringify({ modeles })

const fermetures: (() => void)[] = []
/** À faire à la fin de l'essai. */
export const fermer = (geste: () => void) => void fermetures.push(geste)
export function fermerTout() {
  for (const fermer of fermetures.splice(0)) fermer()
}

/** Le faux serveur de Kua. `repondre` : le corps rendu, ou un statut d'erreur ; `retenue` : ce que ses réponses attendent. */
export async function fauxServeur(repondre: string | number, port = 0) {
  const demandes: { chemin: string; autorisation: string }[] = []
  const scene: { repondre: string | number; retenue?: Promise<void> } = { repondre }
  const serveur = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(demande) {
      const chemin = new URL(demande.url).pathname
      demandes.push({ chemin, autorisation: masquer(demande.headers.get("authorization") ?? "") })
      await scene.retenue
      if (typeof scene.repondre === "number") return new Response("{}", { status: scene.repondre })
      return new Response(scene.repondre, { headers: { "content-type": "application/json" } })
    },
  })
  fermetures.push(() => void serveur.stop(true))
  return { scene, demandes, port: serveur.port!, adresse: `http://127.0.0.1:${serveur.port}`, couper: () => serveur.stop(true) }
}

/**
 * Le faux moteur note les demandes reçues, dans l'ordre. `statuts` : ses réponses, par « MÉTHODE chemin » ou par chemin,
 * 200 sinon ; une liste sert une fois chacun, dans l'ordre. `scene.retenue` : ce que ses réponses attendent ;
 * `scene.retenues` : la même chose, pour un seul chemin.
 */
export async function fauxMoteur(statuts: Record<string, number | number[]> = {}) {
  const scene: { retenue?: Promise<void>; retenues?: Record<string, Promise<void>> } = {}
  /** Le jeton qu'il a, comme le vrai : pris dès la demande, oublié à `DELETE` ; un refus n'y change rien. */
  const etat: { jeton?: string; refus: number } = { refus: 0 }
  const demandes: { methode: string; chemin: string; autorisation: string; corps: string }[] = []
  const serveur = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0, // une réponse retenue n'est pas coupée par ce serveur
    async fetch(demande) {
      const chemin = new URL(demande.url).pathname
      const autorisation = demande.headers.get("authorization") ?? ""
      const corps = await demande.text()
      demandes.push({ methode: demande.method, chemin, autorisation, corps: masquer(corps) })
      const prevu = statuts[`${demande.method} ${chemin}`] ?? statuts[chemin] ?? 200
      const statut = typeof prevu === "number" ? prevu : (prevu.shift() ?? 200)
      if (statut !== 200) etat.refus++
      else if (chemin === "/kua/jeton") etat.jeton = demande.method === "PUT" ? JSON.parse(corps).jeton : undefined
      await (scene.retenues?.[chemin] ?? scene.retenue)
      return statut === 200 ? Response.json(true) : new Response(null, { status: statut })
    },
  })
  fermetures.push(() => void serveur.stop(true))
  return { demandes, statuts, scene, jeton: () => etat.jeton, refus: () => etat.refus, port: serveur.port! }
}

/** Un accès au moment où le moteur vient de démarrer : liste lue une fois, jeton remis s'il y en a un. */
export async function preparerAcces(options: {
  serveur?: { adresse: string }
  moteur?: { port: number }
  sansJeton?: boolean
}) {
  const coffre = coffreDuMac()
  const adresse = options.serveur?.adresse
  /** Comme une connexion faite dans une autre fenêtre. */
  const poserJeton = () => poserAcces(coffre, adresse ?? "https://kua.invalid", JETON)
  if (!options.sansJeton) await poserJeton()
  const acces = creerAcces(() => coffre.secrets, { KUA_PASSERELLE_URL: adresse })
  const depart = await acces.preparer()
  if (options.moteur) await depart.remettre(options.moteur.port, MOT_DE_PASSE)
  return { acces, depart, poserJeton }
}

type Message = { type: string; [cle: string]: unknown }
type Interne = {
  initConnectionPromise: Promise<void>
  attachToWebview: (webview: object) => void
  dispose: () => void
  fetchAndSendProviders: () => Promise<void>
  fetchAndSendConfig: () => Promise<void>
  handleEvent: (evenement: { type: string; properties: object }) => void
  [cle: string]: unknown
}

/**
 * Un vrai KiloProvider : ses fournisseurs viennent d'un faux moteur sans modèle, son accès et ses réglages de l'essai.
 * `lectures` : ce que le faux moteur répond à la place ; les réglages sont alors lus pour de vrai, chez lui.
 */
export async function fauxPanneau(
  kuaAcces: object | undefined,
  fournisseurs: () => unknown = () => ({ all: [], connected: [], default: {} }),
  reglages: { hideTopBar?: boolean } = {},
  lectures?: object,
) {
  const messages: Message[] = []
  const client = {
    kilo: { authStatus: async () => ({ data: { authenticated: false } }), profile: async () => ({ data: null }) },
    provider: { list: async () => ({ data: fournisseurs() }) },
    ...lectures,
  }
  const rien = () => () => undefined
  const etats: ((etat: string) => Promise<void>)[] = []
  const flux = { coupe: false }
  const connexion = {
    // Un faux accès n'a pas à dire ce qu'un essai ne regarde pas.
    kuaAcces: kuaAcces ? { surPanne: rien, ...kuaAcces } : kuaAcces,
    connect: async () => {},
    getClient: () => {
      if (flux.coupe) throw new Error("Not connected")
      return client
    },
    drainPendingPrompts: async () => {},
    onEventFiltered: rien,
    onStateChange: (suivre: (etat: string) => Promise<void>) => {
      etats.push(suivre)
      return () => undefined
    },
    onSessionAcknowledged: rien,
    onNotificationDismissed: rien,
    onClearPendingPrompts: rien,
    onLanguageChanged: rien,
    onProfileChanged: rien,
    onFavoritesChanged: rien,
    onModelSelectorExpandedChanged: rien,
    registerDirectoryProvider: rien,
    unregisterVisible: () => undefined,
    unregisterAttached: () => undefined,
    getServerInfo: () => ({ port: 12345 }),
    getServerConfig: () => ({ baseUrl: "http://127.0.0.1:12345", password: "essai" }),
    getConnectionState: () => "connected" as const,
    getConnectionError: () => null,
    resolveEventSessionId: () => undefined,
  }
  const panneau = new KiloProvider({} as never, connexion as never, undefined, {
    rootDirectory: () => "/projet",
    ...reglages,
  }) as unknown as Interne // as : l'essai lit et remplace des membres privés, comme ceux de Kilo
  const recepteur = Promise.withResolvers<(message: Message) => Promise<void>>()
  panneau.initConnectionPromise = Promise.resolve()
  panneau.attachToWebview({
    postMessage: async (message: Message) => messages.push(message),
    onDidReceiveMessage: (recevoir: (message: Message) => Promise<void>) => {
      recepteur.resolve(recevoir)
      return { dispose: () => {} }
    },
  })
  /** Les réglages relus : seul leur nombre compte ici. */
  const relus = { reglages: 0 }
  if (lectures) panneau.connectionState = "connected"
  else
    panneau.fetchAndSendConfig = async () => {
      relus.reglages++
      panneau.cachedConfigMessage = { config: { model: "kua/qwen/zorglub-9" } }
    }
  for (const nom of ["Agents", "Skills", "Commands", "IndexingStatus", "Notifications"])
    panneau[`fetchAndSend${nom}`] = async () => {}
  const recus = (type: string) => messages.filter((message) => message.type === type)
  /** Le panneau envoie ce message à l'extension. */
  const recevoir = await recepteur.promise
  /** La connexion au moteur se coupe ou revient. */
  const passer = (etat: "connecting" | "connected") => {
    flux.coupe = etat === "connecting" // comme le vrai service : aucune lecture ne part
    return Promise.all(etats.map((suivre) => suivre(etat)))
  }
  return { panneau, recevoir, relus, messages, recus, dernier: (type: string) => recus(type).at(-1), passer }
}
