// kua_change: fichier de Kua. Ce que l'agent peut faire dans la page du navigateur intégré, et ce qui lui est refusé.
//
// Le courtier (`browser-broker.ts`) appelle `traiter` pour deux demandes du moteur : `/browser/where` (où est la page, et de
// quel élément s'agit-il ? le moteur demande l'accord) et `/browser/act` (le geste, avec l'endroit accordé). Les refus sont
// tenus ici, pas par la description de l'outil. Les phrases partent à l'agent : en anglais, elles disent quoi faire ensuite.
//
// La règle : sur une application locale, l'agent agit librement. Sur un site public, chaque geste a son accord, et ne sert
// qu'une fois : ce que la carte dit de l'élément est relu dans la page juste avant d'agir, et le moindre écart annule tout.
// Ni le contenu d'un cadre d'un autre site ni la valeur d'un champ secret ne sortent.
//
// Un geste vise un élément tenu par une poignée, liée à son document : si la page part ailleurs entre la vérification et le
// geste, la poignée est morte et rien n'arrive sur la page neuve. Les fonctions passées à `evaluate` sont jouées dans la
// page depuis leur texte : elles ne se servent de rien d'autre dans ce fichier.
import { randomUUID } from "node:crypto"
import type { ElementHandle, Frame, Locator, Page, Request } from "playwright-core"

const ACTIONS = ["read", "click", "fill", "press", "select"] as const
type Action = (typeof ACTIONS)[number]
const TOUCHES = new Set(
  "Enter Tab Escape ArrowUp ArrowDown ArrowLeft ArrowRight Backspace Delete Home End PageUp PageDown Space".split(" "),
)

const MAX_TEXTE = 4_000
const MAX_RELEVE = 20_000
const MAX_ADRESSE = 2_000
const MAX_TITRE = 300
const MAX_ERREURS = 10
const MAX_ERREUR = 500
const MAX_IMAGE = 2 * 1024 * 1024
/** Au-delà, un champ ou un cadre du relevé est caché sans être regardé. */
const MAX_LIGNES_JUGEES = 200
const MAX_PROFONDEUR = 10
/** Les secrets gardés par page : au-delà, les plus anciens s'oublient. */
const MAX_SECRETS = 200
const MAX_VALEUR = 10_000
/** Plus courte, une valeur se confondrait avec le reste du texte ; son champ, lui, est toujours caché. */
const MIN_VALEUR = 3
const DELAI_GESTE = 5_000
/** Sur un site public, l'élément répond vite ou pas du tout : la page n'a pas le temps de changer sous l'accord. */
const DELAI_GESTE_ACCORDE = 1_000
const DELAI_VISEE = 1_000
const DELAI_RELEVE = 10_000
/** Passé ce temps sans que la page demande à partir, le geste l'a laissée où elle est. */
const DELAI_DEPART = 500
const PAS_DEPART = 25
/** Le nom de l'élément visé, montré à l'utilisateur ; le moteur refuse plus long. */
const MAX_ELEMENT = 80
/** Une destination ou une option sur la carte. */
const MAX_MONTRE = 200
/** Les gestes annoncés qui attendent leur accord : au-delà, les plus anciens s'oublient, et se redemandent. */
const MAX_PROMESSES = 20
const CACHE = "[hidden]"
const ETRANGER = "- iframe: [content of another site, not shown]"

/** Mots de passe, codes à usage unique et cartes de paiement : ce que le site déclare, puis ce que le nom du champ dit. */
const SECRETS_DECLARES = [
  'input[type="password"]',
  '[autocomplete~="current-password" i]',
  '[autocomplete~="new-password" i]',
  '[autocomplete~="one-time-code" i]',
  '[autocomplete*="cc-" i]',
]
const parLeNom = (tests: string[]) =>
  ["input", "textarea", "[contenteditable]"].flatMap((champ) =>
    ["name", "id", "autocomplete"].flatMap((attribut) => tests.map((test) => `${champ}[${attribut}${test} i]`)),
  )
const SECRETS = [
  ...SECRETS_DECLARES,
  ...parLeNom(["pass", "pwd", "secret", "cvc", "cvv", "cardnumber", "card-number"].map((mot) => `*="${mot}"`)),
].join(", ")
/** Sur un site public, où l'agent agirait pour l'utilisateur, d'autres noms suffisent à écarter un champ. */
const SECRETS_EN_LIGNE = [
  SECRETS,
  ...parLeNom([
    ...["mdp", "motdepasse", "cardnum", "card_number"].map((mot) => `*="${mot}"`),
    ...["security-code", "security_code", "securitycode"].map((mot) => `*="${mot}"`),
    // Courts : au début ou à la fin seulement, sinon « footprint » en serait un.
    ...["otp", "iban"].flatMap((mot) => [`^="${mot}"`, `$="${mot}"`]),
  ]),
].join(", ")
const secretsDe = (page: Page) => (estLocale(URL.parse(page.url())) ? SECRETS : SECRETS_EN_LIGNE)
/** Leur nom peut parler d'un secret, ils n'en contiennent pas. */
const SANS_SAISIE = ["submit", "button", "reset", "image", "checkbox", "radio", "file"]

/** Tout ce qui peut porter un cadre. */
const CADRES = "iframe, frame, object, embed"

export class Refus extends Error {}

const AUCUNE = "No page is open in the Integrated Browser for this conversation. Open one with browser_open first."
const TOMBEE = "The page stopped working. Open it again with browser_open."
const PAS_CHARGEE = "No web page is loaded in the Integrated Browser. Open one with browser_open."
const AILLEURS = "The page moved to another site before the action. Nothing was done. Use read again."
const SANS_ACCORD = "The user has not approved this action on this public site. Nothing was done."
const SANS_REPERE = "On a public site this action needs a ref: the user must see where the key goes. Use read to get refs."
const SANS_NOM = "This element has no name the user could recognize. Nothing was done. Aim at another element."
const SANS_OPTION = "This option is not in this list. Nothing was done. Use read to see the options."
const SECRET =
  "This is a secret field (password, code, bank details). On a public site, acting on it is not allowed, even with approval: the user must fill it in themselves in the Integrated Browser."
const PLUSIEURS = "This element holds other links or buttons. Nothing was done. Click the precise one instead."
const SANS_FOCUS = "The element did not keep the focus. Nothing was done. Aim at the field itself, or use read again."
const RECHARGEE = "The page changed before the action. Nothing was done. Use read again to get new refs."
const PERIME = "This ref is not in the last snapshot of the page, or the element is gone. Use read again to get new refs."
const CADRE = "This element belongs to a frame of another site. Acting there is not allowed."
const CONTIENT = "This element holds a frame, so the click could reach another site. Click a precise element instead."
const FICHIER = "File fields are never allowed. Ask the user to choose the file."
const ARRETE = "The action was stopped by the user."
const COUVERT = "The element did not respond: it may be hidden, disabled or covered by another one. Use read again."
const INCONNUE = "The action failed for an unexpected reason. Use read again to see the page."
const ILLISIBLE = "The page kept changing and could not be read. Use read again."
const FAIT = "The action was done, but the page could not be read afterwards. Use read to see the result."

export type Onglet = {
  page: Page
  browserId: string
  /** L'état vivant du courtier : la navigation change à chaque document neuf. */
  etat: { readonly navigation: number; readonly logs?: string[] }
  tombee: boolean
  /** Le site où la page demande à aller, tant que l'utilisateur n'a pas répondu dans la fenêtre de l'éditeur. */
  readonly passage: string | undefined
  photographier: (masques: Locator[]) => Promise<Buffer>
  /** Le journal de l'extension, que l'agent ne lit pas. */
  noter: (detail: string) => void
}

type Lieu = { browserId: string; origin: string; local: boolean; navigation: number }
type Geste = Omit<Lieu, "local"> & { action: Action; ref?: string; text?: string; accord?: string }
/** Ce que la carte dit du geste : coupé, valeurs secrètes cachées. */
type Annonce = {
  element: string
  role: string
  option?: string
  destination?: string
  /** Rendu avec le geste, une fois la carte acceptée : c'est cette carte-là, et ce qu'elle montrait, qui est accordée. */
  billet: string
}
type Rendu = {
  url: string
  title?: string
  snapshot: string
  truncated: boolean
  errors: string[]
  moved?: string
  /** Le site où la page demande à aller : l'utilisateur n'a pas encore répondu. */
  asks?: string
  screenshot?: string
  mime?: "image/jpeg"
  /** Le nom de l'élément visé, pris au relevé montré. */
  element?: string
}
type Poignee = ElementHandle<Node>

/** Un élément tel que la page le dit, en entier : ni coupé ni caché, il ne sort jamais d'ici. */
type Portrait = { nom: string; role: string; option?: string; destination?: string }
const TRAITS = ["nom", "role", "option", "destination"] as const
/** Un geste annoncé à l'utilisateur : lequel, et de quoi vérifier que rien n'a changé depuis sa carte. */
type Promesse = { geste: string; cible: Poignee; portrait: Portrait }

/**
 * Ce que Kua retient d'une page : les repères que l'agent a vus en dernier, les messages déjà rendus, les secrets lus, et les
 * gestes annoncés sur un site public.
 */
type Suivi = {
  navigation: number
  reperes: Set<string>
  noms: Map<string, string>
  journal: string[]
  secrets: Set<string>
  promesses: Map<string, Promesse>
}
const suivis = new WeakMap<Page, Suivi>()

function suiviDe(page: Page): Suivi {
  const connu = suivis.get(page)
  if (connu) return connu
  const neuf: Suivi = {
    navigation: -1,
    reperes: new Set(),
    noms: new Map(),
    journal: [],
    secrets: new Set(),
    promesses: new Map(),
  }
  suivis.set(page, neuf)
  return neuf
}

export async function traiter(
  chemin: "/browser/where" | "/browser/act",
  onglet: Onglet | undefined,
  corps: unknown,
  arret: AbortSignal,
): Promise<(Lieu & Partial<Annonce>) | Rendu> {
  if (!onglet) throw new Refus(AUCUNE)
  if (chemin === "/browser/where") return annoncer(onglet, corps)
  const geste = lire(corps)
  verifier(onglet, geste, arret)
  // Prise une fois pour toutes : quoi qu'il arrive ensuite, cet accord ne resservira pas.
  const promesse = geste.action === "read" || situer(onglet).local ? undefined : tenue(onglet.page, geste)
  const lisible = await relireSecrets(onglet.page)
  if (geste.action === "read") return rendre(onglet, geste, lisible)
  // Lu avant le geste : le relevé d'après remplace les noms, et l'élément a pu disparaître.
  const nom = geste.ref ? suiviDe(onglet.page).noms.get(geste.ref) : undefined
  const saisie = await jouer(onglet, geste, arret, promesse)
  const rendu = await rendre(onglet, geste, lisible)
  return nom && !saisie ? { ...rendu, element: nom } : rendu
}

/** Où est la page ; et pour un geste sur un site public, ce que la carte en dira. Un geste impossible est refusé ici, sans carte. */
async function annoncer(onglet: Onglet, corps: unknown): Promise<Lieu & Partial<Annonce>> {
  const lieu = situer(onglet)
  const demande = corps as Record<string, unknown> // as : le courtier a vérifié que c'est un objet ; `lire` juge chaque champ
  if (lieu.local || demande.action === undefined || demande.action === "read") return lieu
  const { browserId, origin, navigation } = lieu
  const geste = lire({ ...demande, browserId, origin, navigation, accord: undefined })
  if (!geste.ref) throw new Refus(SANS_REPERE)
  const montre = await promettre(onglet, geste, geste.ref).catch((panne) => {
    throw clarifier(panne, onglet)
  })
  // La page a pu partir pendant qu'on la lisait : l'annonce ne vaudrait pas pour elle.
  const ici = situer(onglet)
  if (ici.origin !== origin || ici.navigation !== navigation) throw new Refus(RECHARGEE)
  return { ...lieu, ...montre }
}

const cleDe = ({ action, ref, text }: Geste) => JSON.stringify([action, ref, text])

/** Lit l'élément dans la page, et retient ce que la carte va en dire pour le comparer juste avant le geste. */
async function promettre(onglet: Onglet, geste: Geste, ref: string): Promise<Annonce> {
  const { page } = onglet
  const cible = await viser(onglet, ref)
  const portrait = await peindre(page, geste, cible, ref)
  await relireSecrets(page)
  const { secrets, promesses } = suiviDe(page)
  const cacher = censeur([...secrets])
  const billet = randomUUID()
  promesses.set(billet, { geste: cleDe(geste), cible, portrait })
  for (const ancienne of promesses.keys()) {
    if (promesses.size <= MAX_PROMESSES) break
    promesses.delete(ancienne)
  }
  const { option, destination } = portrait
  const vers = destination === undefined ? undefined : montrerAdresse(destination, cacher)
  return {
    element: couperNet(cacher(portrait.nom), MAX_ELEMENT),
    role: portrait.role,
    billet,
    ...(option === undefined ? {} : { option: couperNet(cacher(option), MAX_MONTRE) }),
    ...(vers === undefined ? {} : { destination: vers }),
  }
}

/** La promesse de la carte acceptée, retirée aussitôt. Sans elle, ou pour un autre geste, personne n'a rien accordé. */
function tenue(page: Page, geste: Geste): Promesse {
  const { promesses } = suiviDe(page)
  const { accord = "" } = geste
  const promesse = promesses.get(accord)
  promesses.delete(accord)
  if (promesse?.geste !== cleDe(geste)) throw new Refus(SANS_ACCORD)
  return promesse
}

/** Coupe un texte montré à l'utilisateur, et le lui dit ; jamais au milieu d'un signe. */
function couperNet(texte: string, longueur: number): string {
  return texte.length <= longueur ? texte : `${texte.slice(0, longueur - 1).replace(/[\ud800-\udbff]$/, "")}…`
}

/** Le site entier et le chemin, jamais le reste de l'adresse. Le nom du site ne se coupe pas : sa fin dit chez qui l'on va. */
function montrerAdresse(adresse: string, cacher: (texte: string) => string): string | undefined {
  const url = URL.parse(adresse)
  if (!url || !["http:", "https:"].includes(url.protocol)) return undefined
  const place = Math.max(MAX_MONTRE - url.origin.length, 2)
  return url.origin + couperNet(cacher(url.pathname) + (url.search ? "?…" : ""), place)
}

/** Où est vraiment la page : l'adresse que tient Chrome, pas celle qu'on lui a demandée. */
function situer({ page, browserId, etat, tombee }: Onglet): Lieu {
  if (tombee) throw new Refus(TOMBEE)
  const url = URL.parse(page.url())
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new Refus(PAS_CHARGEE)
  return { browserId, origin: url.origin, local: estLocale(url), navigation: etat.navigation }
}

/** L'application que l'utilisateur fait tourner sur son ordinateur. */
const estLocale = (url: URL | null) => url?.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)

function lire(corps: unknown): Geste {
  const recu = corps as Record<string, unknown> // as : le courtier a vérifié que c'est un objet ; chaque champ est jugé ici
  const { origin, browserId, navigation, ref, text } = recu
  const action = ACTIONS.find((connue) => connue === recu.action)
  if (!action) throw new Refus(`Unknown action. Use one of: ${ACTIONS.join(", ")}.`)
  if (typeof origin !== "string" || typeof browserId !== "string" || typeof navigation !== "number")
    throw new Refus("The approved page is missing from the request.")
  if (ref !== undefined && (typeof ref !== "string" || !/^[A-Za-z0-9]{1,16}$/.test(ref))) throw new Refus(PERIME)
  if (text !== undefined && (typeof text !== "string" || text.length > MAX_TEXTE))
    throw new Refus(`The text must be a string of at most ${MAX_TEXTE} characters.`)
  exiger(action, ref, text)
  return { action, origin, browserId, navigation, ref, text, accord: typeof recu.accord === "string" ? recu.accord : undefined }
}

function exiger(action: Action, ref?: string, text?: string): void {
  if (["click", "fill", "select"].includes(action) && !ref) throw new Refus(`The ${action} action needs a ref.`)
  if (["fill", "select"].includes(action) && text === undefined) throw new Refus(`The ${action} action needs text.`)
  if (action === "press" && !TOUCHES.has(text ?? "")) throw new Refus(`Allowed keys: ${[...TOUCHES].join(", ")}.`)
}

/** La page est-elle encore celle de l'accord, et permet-elle ce geste ? Rejoué juste avant chaque geste. */
function verifier(onglet: Onglet, geste: Geste, arret: AbortSignal): void {
  if (arret.aborted) throw new Refus(ARRETE)
  const ici = situer(onglet)
  if (ici.origin !== geste.origin) throw new Refus(AILLEURS)
  if (geste.action === "read") return
  if (ici.browserId !== geste.browserId || ici.navigation !== geste.navigation) throw new Refus(RECHARGEE)
  if (!ici.local && !geste.accord) throw new Refus(SANS_ACCORD)
}

const clarifier = (panne: unknown, { noter }: Onglet) => (panne instanceof Refus ? panne : new Refus(expliquer(panne, noter)))

/**
 * Joue le geste. Sur un site public, `promesse` est ce que l'utilisateur a accepté : elle est vérifiée en dernier. Rend vrai
 * si le nom de l'élément visé contient ce qui est écrit dans un champ.
 */
async function jouer(onglet: Onglet, geste: Geste, arret: AbortSignal, promesse?: Promesse): Promise<boolean> {
  const depart = promesse ? guetter(onglet) : undefined
  try {
    const cible = geste.ref ? await viser(onglet, geste.ref) : undefined
    if (cible) await juger(cible, onglet.page, geste)
    // La page peut gêner cette lecture : on y perd le nom montré, pas le geste.
    const saisie = cible ? await cible.evaluate(nommeParUneSaisie).catch(() => true) : false
    if (geste.action === "press" || geste.action === "fill") {
      await cible?.focus()
      await jugerLeFocus(onglet.page, geste)
    }
    if (promesse) await comparer(onglet.page, geste, cible, promesse)
    verifier(onglet, geste, arret)
    await agir(onglet.page, geste, cible, !!promesse)
    await depart?.attendre()
    return saisie
  } catch (panne) {
    throw clarifier(panne, onglet)
  } finally {
    depart?.cesser()
  }
}

async function agir(page: Page, { action, text = "" }: Geste, cible: Poignee | undefined, accorde: boolean): Promise<void> {
  const options = { timeout: accorde ? DELAI_GESTE_ACCORDE : DELAI_GESTE }
  if (action === "press") return page.keyboard.press(text)
  // `noWaitAfter` : sinon une page lente à partir ferait passer pour manqué un clic déjà fait. `guetter` attend à sa place.
  if (action === "click") return cible?.click(accorde ? { ...options, noWaitAfter: true } : options)
  if (action === "fill") return cible?.fill(text, options)
  await cible?.selectOption(text, options)
}

/** Est-ce toujours l'élément de la carte, dit de la même façon et menant au même endroit ? */
async function comparer(page: Page, geste: Geste, cible: Poignee | undefined, promesse: Promesse): Promise<void> {
  if (!cible || !geste.ref || !(await cible.evaluate(estLeMeme, promesse.cible))) throw new Refus(RECHARGEE)
  const portrait = await peindre(page, geste, cible, geste.ref)
  if (TRAITS.some((trait) => portrait[trait] !== promesse.portrait[trait])) throw new Refus(RECHARGEE)
  if (geste.action !== "press" && geste.action !== "fill") return
  // En dernier : ce qui s'écrit va à l'élément qui a le focus, et la carte a nommé celui-ci.
  const actif = await jugerLeFocus(page, geste)
  if (!actif || !(await actif.evaluate(estLeMeme, cible))) throw new Refus(SANS_FOCUS)
}

/** L'élément tel que la page le dit maintenant. Ce que l'agent ne doit pas toucher sur un site public est refusé ici. */
async function peindre(page: Page, geste: Geste, cible: Poignee, ref: string): Promise<Portrait> {
  const { action, text = "" } = geste
  await juger(cible, page, geste)
  if (await cible.evaluate(estUnChampSecret, { secrets: secretsDe(page), sansSaisie: SANS_SAISIE })) throw new Refus(SECRET)
  if (action === "click" && (await cible.evaluate(porteDAutres))) throw new Refus(PLUSIEURS)
  if (await cible.evaluate(nommeParUneSaisie)) throw new Refus(SANS_NOM)
  // Un relevé à part : passé par `rendre`, il changerait les repères que l'agent connaît.
  const dit = lignesNommees(await page.ariaSnapshot({ mode: "ai", timeout: DELAI_RELEVE })).get(ref)
  if (!dit?.nom.trim()) throw new Refus(SANS_NOM)
  const option = action === "select" ? await cible.evaluate(optionDite, text) : undefined
  if (option === null) throw new Refus(SANS_OPTION)
  const touche = action === "click" ? action : text
  const envoie = action === "click" || (action === "press" && ["Enter", "Space"].includes(text))
  const destination = envoie ? ((await cible.evaluate(versOu, touche)) ?? undefined) : undefined
  return { ...dit, option, destination }
}

/**
 * Après un geste accordé, attend que la page soit partie, si le geste la fait partir : sinon l'ancienne serait rendue comme
 * son résultat. S'arrête dès qu'elle est arrivée, qu'elle demande à passer sur un autre site, ou qu'elle ne bouge pas.
 */
function guetter(onglet: Onglet) {
  const { page, etat } = onglet
  const { origin, navigation } = situer(onglet)
  const vu = { partie: false, arrivee: false }
  const demande = (requete: Request) => {
    if (requete.isNavigationRequest() && cadreDe(requete) === page.mainFrame()) vu.partie = true
  }
  const arrive = (cadre: Frame) => {
    if (cadre === page.mainFrame()) vu.arrivee = true
  }
  page.on("request", demande)
  page.on("framenavigated", arrive)
  return {
    async attendre() {
      const debut = Date.now()
      while (Date.now() - debut < DELAI_GESTE) {
        if (onglet.passage || URL.parse(page.url())?.origin !== origin) return
        if (vu.arrivee && etat.navigation !== navigation) return
        if (!vu.partie && Date.now() - debut >= DELAI_DEPART) return
        await new Promise((suite) => setTimeout(suite, PAS_DEPART))
      }
      throw new Refus(FAIT)
    },
    cesser() {
      page.off("request", demande)
      page.off("framenavigated", arrive)
    },
  }
}

/** Le cadre d'une demande ; Playwright lève une erreur quand il n'existe pas encore. */
function cadreDe(requete: Request): Frame | undefined {
  try {
    return requete.frame()
  } catch {
    return undefined
  }
}

async function viser({ page, etat }: Onglet, ref: string): Promise<Poignee> {
  const suivi = suiviDe(page)
  if (suivi.navigation !== etat.navigation || !suivi.reperes.has(ref)) throw new Refus(PERIME)
  const cible = await page
    .getByRef(ref)
    .elementHandle({ timeout: DELAI_VISEE })
    .catch(() => null)
  if (!cible) throw new Refus(PERIME)
  return cible
}

async function juger(cible: Poignee, page: Page, geste: Geste): Promise<void> {
  const chez = await cible.ownerFrame()
  if (!memeSite(chez, geste.origin)) throw new Refus(CADRE)
  if (await cible.evaluate(estFichier)) throw new Refus(FICHIER)
  if (geste.action === "click" && (await contientUnCadre(cible, page, chez))) throw new Refus(CONTIENT)
}

/** Une touche, ou un texte, va à l'élément qui a le focus, rendu ici : la page a pu le déplacer, jusque dans un cadre. */
async function jugerLeFocus(page: Page, geste: Geste): Promise<Poignee | undefined> {
  let cadre: Frame = page.mainFrame()
  for (let profondeur = 0; profondeur < MAX_PROFONDEUR; profondeur++) {
    if (!memeSite(cadre, geste.origin)) throw new Refus(CADRE)
    const actif = (await cadre.evaluateHandle(leFocus)).asElement()
    if (!actif) return undefined
    const dedans = await actif.contentFrame()
    if (!dedans) {
      await juger(actif, page, geste)
      return actif
    }
    cadre = dedans
  }
  throw new Refus(CADRE)
}

/** Le cadre et tous ceux qui le portent sont-ils du site accordé ? */
function memeSite(cadre: Frame | null, origine: string): boolean {
  if (!cadre) return false
  for (let un: Frame | null = cadre; un; un = un.parentFrame()) {
    if (URL.parse(un.url())?.origin !== origine) return false
  }
  return true
}

const cadresEtrangers = (page: Page, origine: string) => page.frames().filter((cadre) => !memeSite(cadre, origine))

/** La cible porte-t-elle un cadre, même rangé dans un composant web ? On part des cadres que tient Chrome. */
async function contientUnCadre(cible: Poignee, page: Page, chez: Frame | null): Promise<boolean> {
  for (const cadre of page.frames()) {
    if (cadre.parentFrame() !== chez) continue
    const element = await cadre.frameElement()
    if (await element.evaluate(estDans, cible)) return true
  }
  return false
}

/** Jouée dans la page : remonte les parents comme ils s'affichent, hôtes des composants web compris. */
function estDans(noeud: Node, cible: Node): boolean {
  let ici: Node | null = noeud
  while (ici) {
    if (ici === cible) return true
    const { assignedSlot }: { assignedSlot?: Node | null } = ici as Element // as : absent des nœuds qui n'en ont pas
    ici = assignedSlot ?? ici.parentNode ?? (ici as ShadowRoot).host ?? null // as : seule une racine de composant a un hôte
  }
  return false
}

/** Jouée dans la page : un masque trouve-t-il ce cadre ? Pas dans un composant web fermé. */
function seMasque(noeud: Node): boolean {
  let racine = noeud.getRootNode()
  while ("host" in racine) {
    const composant = racine as ShadowRoot // as : seule une racine de composant a un hôte
    if (composant.mode === "closed") return false
    racine = composant.host.getRootNode()
  }
  return true
}

/** Jouée dans la page. Une étiquette agit sur son champ : les deux sont jugés. */
function estFichier(noeud: Node): boolean {
  const element = noeud as Element // as : un repère et le focus désignent toujours un élément
  const cibles = [element, element.closest("label")?.control ?? element]
  return cibles.some((cible) => cible.matches('input[type="file"]'))
}

/** Jouée dans la page. */
function estLeMeme(noeud: Node, autre: Node): boolean {
  return noeud === autre
}

/** Jouée dans la page. L'élément, ce qui le porte, ou le champ de son étiquette. */
function estUnChampSecret(noeud: Node, { secrets, sansSaisie }: { secrets: string; sansSaisie: string[] }): boolean {
  const element = noeud as Element // as : un repère désigne toujours un élément
  return [element, element.closest("label")?.control].some((cible) => {
    const champ = cible?.closest(secrets)
    return !!champ && !sansSaisie.includes(String("type" in champ ? champ.type : ""))
  })
}

/** Jouée dans la page : cliquer cet élément pourrait-il tomber sur un lien ou un bouton qu'il contient, et que rien ne dit ? */
function porteDAutres(noeud: Node): boolean {
  const element = noeud as Element // as : un repère désigne toujours un élément
  if (element.closest("a[href], button, select")) return false
  const autres = 'a[href], area[href], button, [role="button"], [role="link"]'
  // Une étiquette contient son propre champ : c'est lui que l'on vise.
  const champs = element.closest("label") ? "" : ', input:not([type="hidden"]), select, textarea'
  return element.querySelector(autres + champs) !== null
}

/** Jouée dans la page : le libellé de l'option que ce texte désigne, comme Playwright la trouve ; rien si elle n'y est pas. */
function optionDite(noeud: Node, voulue: string): string | null {
  const element = noeud as Element // as : un repère désigne toujours un élément
  const liste = element.matches("select") ? element : element.closest("label")?.control
  if (!liste?.matches("select")) return null
  for (const option of liste.querySelectorAll("option")) {
    const texte = (option.textContent ?? "").replace(/\s+/g, " ").trim()
    const libelle = option.getAttribute("label") || texte
    if ((option.getAttribute("value") ?? texte) === voulue || libelle === voulue) return libelle
  }
  return null
}

/**
 * Jouée dans la page : l'adresse entière où ce geste envoie, un lien ou un formulaire ; rien si l'élément n'en dit rien.
 * `touche` : « click », « Enter » ou « Space ». Entrée dans un champ envoie son formulaire, comme son premier bouton d'envoi.
 */
function versOu(noeud: Node, touche: string): string | null {
  const element = noeud as Element // as : un repère désigne toujours un élément
  const absolue = (adresse: string) => {
    try {
      return new URL(adresse, document.baseURI).href
    } catch {
      return adresse
    }
  }
  const lien = touche === "Space" ? null : element.closest("a[href], area[href]")
  if (lien) return absolue(lien.getAttribute("href") ?? "")
  const envois = 'button:not([type="button"]):not([type="reset"]), input[type="submit"], input[type="image"]'
  const vise = element.closest("button, input") ?? element.closest("label")?.control ?? element
  const champ = vise as HTMLInputElement // as : les champs ont un formulaire ; un autre élément n'en a pas, et `form` y manque
  if (!champ.form) return null
  const parEntree = touche === "Enter" && champ.matches("input")
  if (!champ.matches(envois) && !parEntree) return null
  const racine = champ.getRootNode() as ParentNode // as : un élément de la page a pour racine le document ou un arbre caché
  const boutons = [...racine.querySelectorAll<HTMLInputElement>(envois)]
  const bouton = champ.matches(envois) ? champ : boutons.find((autre) => autre.form === champ.form)
  return absolue(bouton?.getAttribute("formaction") || champ.form.getAttribute("action") || "")
}

/** Jouée dans la page : le nom de l'élément vient-il d'un texte modifiable, le sien ou celui d'un champ qu'il contient ? */
function nommeParUneSaisie(noeud: Node): boolean {
  const element = noeud as HTMLInputElement // as : un repère désigne un élément ; seuls les champs ont des étiquettes
  const ids = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)
  if (ids.length === 0 && element.getAttribute("aria-label")?.trim()) return false
  const sansTexte = ["hidden", "checkbox", "radio", "button", "submit", "reset", "image"]
  const modifiable = '[contenteditable]:not([contenteditable="false"])'
  const champs = `input${sansTexte.map((type) => `:not([type="${type}"])`).join("")}, textarea, select, ${modifiable}`
  const contient = (zone: ParentNode): boolean =>
    [...zone.querySelectorAll("*")].some(
      (dedans) =>
        (dedans !== element && dedans.matches(champs)) || (!!dedans.shadowRoot && contient(dedans.shadowRoot)),
    )
  // as : la racine d'un élément est la page, un composant web, ou un élément détaché ; toutes savent chercher.
  const racine = element.getRootNode() as unknown as ParentNode
  const designees = ids.map((id) => racine.querySelector(`[id=${JSON.stringify(id)}]`))
  return [element, ...(element.labels ?? []), ...designees].some(
    (zone) =>
      !!zone &&
      (!!zone.closest("[contenteditable]")?.matches(modifiable) ||
        (zone !== element && zone.matches(champs)) ||
        contient(zone) ||
        (!!zone.shadowRoot && contient(zone.shadowRoot))),
  )
}

/** Jouée dans la page. */
function leFocus() {
  let actif = document.activeElement
  while (actif?.shadowRoot?.activeElement) actif = actif.shadowRoot.activeElement
  return actif
}

/** Jouée dans la page : les valeurs des champs secrets, dans les composants web aussi. Un bouton n'en est pas un. */
function valeursSecretes({ secrets, sansSaisie }: { secrets: string; sansSaisie: string[] }) {
  const racines: (Document | ShadowRoot)[] = [document]
  const valeurs: string[] = []
  for (const racine of racines) {
    for (const element of racine.querySelectorAll("*")) if (element.shadowRoot) racines.push(element.shadowRoot)
    for (const champ of racine.querySelectorAll(secrets)) {
      if (sansSaisie.includes(String("type" in champ ? champ.type : ""))) continue
      const valeur = "value" in champ ? champ.value : champ.textContent
      if (typeof valeur === "string" && valeur !== "") valeurs.push(valeur)
    }
  }
  return valeurs
}

/** Garde avec la page les secrets qu'elle montre maintenant. Rend faux si un cadre n'a pas pu être lu. */
async function relireSecrets(page: Page): Promise<boolean> {
  const quoi = { secrets: secretsDe(page), sansSaisie: SANS_SAISIE }
  const lus = await Promise.all(page.frames().map((cadre) => cadre.evaluate(valeursSecretes, quoi).catch(() => undefined)))
  const { secrets } = suiviDe(page)
  for (const valeur of lus.flatMap((valeurs) => valeurs ?? [])) {
    const gardee = valeur.slice(0, MAX_VALEUR)
    secrets.delete(gardee)
    secrets.add(gardee)
  }
  for (const ancien of secrets) {
    if (secrets.size <= MAX_SECRETS) break
    secrets.delete(ancien)
  }
  return !lus.includes(undefined)
}

/** Ce que l'agent voit après le geste. La page a pu partir : le contenu d'un autre site attend son propre accord. */
async function rendre(onglet: Onglet, geste: Geste, lisible: boolean): Promise<Rendu> {
  for (let essai = 0; essai < 2; essai++) {
    await onglet.page.waitForLoadState("domcontentloaded", { timeout: DELAI_GESTE }).catch(() => undefined)
    const lieu = situer(onglet)
    if (lieu.origin !== geste.origin) return partie(onglet, lieu.origin)
    const rendu = await relever(onglet, geste, lisible).catch(() => undefined)
    const apres = situer(onglet)
    if (apres.origin !== geste.origin) return partie(onglet, apres.origin)
    // Le geste fait demander un autre site : la page d'avant, encore là, n'est pas ce qu'il a donné.
    const { passage } = onglet
    if (passage && geste.action !== "read") return { url: passage, snapshot: "", truncated: false, errors: [], asks: passage }
    if (!rendu || apres.navigation !== lieu.navigation) continue
    const reperes = new Set([...rendu.snapshot.matchAll(/\[ref=([A-Za-z0-9]+)\]/g)].map(([, ref]) => ref))
    const journal = [...(onglet.etat.logs ?? [])]
    // Du relevé montré, donc déjà caché et élagué.
    const noms = new Map([...lignesNommees(rendu.snapshot)].map(([ref, { nom }]) => [ref, nom.slice(0, MAX_ELEMENT)]))
    Object.assign(suiviDe(onglet.page), { navigation: lieu.navigation, reperes, noms, journal } satisfies Partial<Suivi>)
    return rendu
  }
  throw new Refus(geste.action === "read" ? ILLISIBLE : FAIT)
}

/** Une ligne nommée du relevé : guillemet de clé, rôle, nom, puis les attributs entre crochets. */
const NOMMEE = /^\s*- ('?)([a-z]+) "((?:[^"\\]|\\.)*)"((?: \[[^\]]*\])*)/

/** Le rôle et le nom entier de chaque repère d'un relevé. Jamais ce qui suit les attributs : la valeur. */
function lignesNommees(releve: string): Map<string, { role: string; nom: string }> {
  const lignes = new Map<string, { role: string; nom: string }>()
  for (const ligne of releve.split("\n")) {
    const lue = NOMMEE.exec(ligne)
    const ref = lue ? repere(lue[4]) : undefined
    if (!lue || !ref) continue
    // Une clé entre apostrophes double les siennes.
    const nom = lue[1] ? lue[3].replaceAll("''", "'") : lue[3]
    lignes.set(ref, { role: lue[2], nom: nom.replace(/\\(["\\])/g, "$1") })
  }
  return lignes
}

function partie({ page }: Onglet, origine: string): Rendu {
  suiviDe(page).reperes.clear()
  return { url: origine, snapshot: "", truncated: false, errors: [], moved: origine }
}

async function relever(onglet: Onglet, geste: Geste, lisible: boolean): Promise<Rendu> {
  const { page, etat } = onglet
  const { journal, secrets } = suiviDe(page)
  const dejaLa = cadresEtrangers(page, geste.origin)
  const brut = await page.ariaSnapshot({ mode: "ai", timeout: DELAI_RELEVE })
  const titre = await page.title()
  const complet = (await relireSecrets(page)) && lisible
  // Un cadre étranger avant ou après le relevé a pu l'être pendant.
  const etrangers = new Set([...dejaLa, ...cadresEtrangers(page, geste.origin)])
  const rienACacher = complet && secrets.size === 0
  const cacher = censeur([...secrets])
  const { texte, coupe } = couper(cacher(await elaguer(brut, jugeDeLigne(page, geste.origin, etrangers, rienACacher))))
  // Elles servent à mettre au point son application. Sur un site public, elles pourraient venir d'un autre site.
  const erreurs = situer(onglet).local ? nouvelles(journal, etat.logs ?? []).filter(estUneErreur) : []
  const rendu: Rendu = {
    url: cacher(page.url()).slice(0, MAX_ADRESSE),
    title: cacher(titre).slice(0, MAX_TITRE),
    snapshot: texte,
    truncated: coupe,
    errors: erreurs.slice(-MAX_ERREURS).map((erreur) => cacher(erreur).slice(0, MAX_ERREUR)),
  }
  if (geste.action !== "read") return rendu
  const image = await imager(onglet, geste.origin, etrangers, rienACacher).catch(() => undefined)
  if (!image || image.byteLength > MAX_IMAGE) return rendu
  return { ...rendu, screenshot: `data:image/jpeg;base64,${image.toString("base64")}`, mime: "image/jpeg" }
}

/** L'image de la page, champs secrets et cadres masqués ; pas d'image si un cadre étranger peut y échapper. */
async function imager({ page, photographier }: Onglet, origine: string, etrangers: Set<Frame>, rienACacher: boolean) {
  for (const cadre of etrangers) {
    // Un cadre porté par un autre cadre étranger disparaît avec lui.
    if (!memeSite(cadre.parentFrame(), origine)) continue
    const element = await cadre.frameElement()
    if (!(await element.evaluate(seMasque))) return undefined
  }
  const selecteur = [...(rienACacher ? [] : [secretsDe(page)]), ...(etrangers.size > 0 ? [CADRES] : [])].join(", ")
  const image = await photographier(selecteur ? page.frames().map((cadre) => cadre.locator(selecteur)) : [])
  const arrive = cadresEtrangers(page, origine).some((cadre) => !etrangers.has(cadre))
  return arrive ? undefined : image
}

/** Coupé à la fin d'une ligne, pour ne pas montrer un repère tronqué. */
function couper(texte: string): { texte: string; coupe: boolean } {
  if (texte.length <= MAX_RELEVE) return { texte, coupe: false }
  const fin = texte.lastIndexOf("\n", MAX_RELEVE)
  return { texte: texte.slice(0, fin > 0 ? fin : MAX_RELEVE), coupe: true }
}

/** Efface ces valeurs d'un texte, telles quelles ou telles qu'un relevé, une adresse ou du JSON les réécrit. */
function censeur(valeurs: string[]): (texte: string) => string {
  const formes = valeurs.flatMap((valeur) => {
    const nette = valeur.replace(/\s+/g, " ").trim()
    const adresse = encodeURIComponent(valeur.replace(/\p{Surrogate}/gu, ""))
    return [valeur, nette, JSON.stringify(nette).slice(1, -1), adresse, adresse.replace(/%20/g, "+")]
  })
  // Une ligne du relevé écrite entre apostrophes double les siennes.
  const doublees = formes.map((forme) => forme.replaceAll("'", "''"))
  const cachees = [...new Set([...formes, ...doublees])].filter(({ length }) => length >= MIN_VALEUR).sort((a, b) => b.length - a.length)
  const effacer = (texte: string) => cachees.reduce((reste, forme) => reste.replaceAll(forme, CACHE), texte)
  // Une adresse peut coder chaque signe à sa façon : on la juge décodée.
  const porte = (mot: string) => [mot, mot.replaceAll("+", " ")].map(decoder).some((clair) => effacer(clair) !== clair)
  return (texte) => effacer(texte).replace(/\S+/g, (mot) => (mot.includes("%") && porte(mot) ? leSite(mot) + CACHE : mot))
}

/** Le texte derrière les « %XX » d'une adresse ; ce qui ne se décode pas reste tel quel. */
function decoder(mot: string): string {
  return mot.replace(/(?:%[0-9a-f]{2})+/gi, (suite) => {
    try {
      return decodeURIComponent(suite)
    } catch {
      return suite
    }
  })
}

/** Le site d'une adresse, sans rien de ce qui le suit ; vide pour une adresse relative ou qui porte un compte. */
function leSite(mot: string): string {
  return /^https?:\/\/[^/?#@]+\//i.exec(mot)?.[0] ?? ""
}

/** Remplace les lignes que `juger` réécrit, et enlève tout ce qui est rangé dessous. */
async function elaguer(releve: string, juger: (ligne: string) => Promise<string | undefined>): Promise<string> {
  const rendu: string[] = []
  let retraitCache: number | undefined
  for (const ligne of releve.split("\n")) {
    const retrait = ligne.search(/\S/)
    if (retraitCache !== undefined && (retrait < 0 || retrait > retraitCache)) continue
    const remplacee = await juger(ligne)
    retraitCache = remplacee === undefined ? undefined : retrait
    rendu.push(remplacee ?? ligne)
  }
  return rendu.join("\n")
}

/** Une ligne de champ du relevé : retrait, guillemet de clé, rôle, nom, puis les attributs entre crochets. */
const CHAMP =
  /^\s*- ('?)(?:textbox|searchbox|combobox|spinbutton|slider|listbox)\b(?: "(?:[^"\\]|\\.)*")?((?: \[[^\]]*\])*)\1/
const IFRAME = /^\s*- '?iframe\b(?: "(?:[^"\\]|\\.)*")?((?: \[[^\]]*\])*)/

/** Cache le contenu des cadres étrangers et des champs secrets, quelle que soit la façon de l'écrire ; dans le doute aussi. */
function jugeDeLigne(page: Page, origine: string, etrangers: Set<Frame>, rienACacher: boolean) {
  let jugees = 0
  return async (ligne: string): Promise<string | undefined> => {
    const cadre = IFRAME.exec(ligne)
    if (cadre) {
      const montre = ++jugees <= MAX_LIGNES_JUGEES && (await estDuSite(page, cadre[1], origine, etrangers))
      return montre ? undefined : ligne.replace(/\S.*$/, ETRANGER)
    }
    const champ = rienACacher ? null : CHAMP.exec(ligne)
    if (!champ || champ[0].length === ligne.length) return undefined
    const montre = ++jugees <= MAX_LIGNES_JUGEES && !(await estSecret(page, champ[2]))
    return montre ? undefined : `${champ[0]}: ${CACHE}`
  }
}

const repere = (attributs: string) => /\[ref=([A-Za-z0-9]+)\]/.exec(attributs)?.[1]

async function estDuSite(page: Page, attributs: string, origine: string, etrangers: Set<Frame>): Promise<boolean> {
  const ref = repere(attributs)
  if (!ref) return false
  const element = await page
    .getByRef(ref)
    .elementHandle({ timeout: DELAI_VISEE })
    .catch(() => null)
  const cadre = await element?.contentFrame().catch(() => null)
  return !!cadre && !etrangers.has(cadre) && memeSite(cadre, origine)
}

async function estSecret(page: Page, attributs: string): Promise<boolean> {
  const ref = repere(attributs)
  if (!ref) return true
  return page
    .getByRef(ref)
    .evaluate((element, secrets) => element.matches(secrets), secretsDe(page), { timeout: DELAI_VISEE })
    .catch(() => true)
}

/** Le courtier ne garde que les derniers messages : ce qui suit le plus long morceau déjà rendu est neuf. */
function nouvelles(avant: string[], maintenant: string[]): string[] {
  for (let commun = Math.min(avant.length, maintenant.length); commun > 0; commun--) {
    if (avant.slice(-commun).every((ligne, rang) => ligne === maintenant[rang])) return maintenant.slice(commun)
  }
  return maintenant
}

/** Le courtier écrit `[type] message` ; une erreur non rattrapée n'a pas de type. */
const BAVARDAGE =
  /^\[(?:log|debug|info|warning|dir|dirxml|table|trace|clear|startGroup|startGroupCollapsed|endGroup|profile|profileEnd|count|time|timeEnd)\]/
const estUneErreur = (ligne: string) => !BAVARDAGE.test(ligne)

/** Une panne de Playwright en une phrase fixe : la sienne peut citer la page ou le texte écrit. */
function expliquer(panne: unknown, noter: Onglet["noter"]): string {
  const message = panne instanceof Error ? panne.message : String(panne)
  if (/Timeout \d+ms exceeded/.test(message)) return COUVERT
  if (/has been closed/.test(message)) return TOMBEE
  if (/not attached|detached|destroyed|navigat/i.test(message)) return PERIME
  // La première ligne seulement : la suite, le journal de Playwright, répète le texte écrit.
  noter(message.split(/\n|Call log:/, 1)[0].slice(0, MAX_TITRE))
  return INCONNUE
}
