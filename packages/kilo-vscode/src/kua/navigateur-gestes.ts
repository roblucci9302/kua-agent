// kua_change: fichier de Kua. Ce que l'agent peut faire dans la page du navigateur intégré, et ce qui lui est refusé.
//
// Le courtier (`browser-broker.ts`) appelle `traiter` pour deux demandes du moteur : `/browser/where` (où est la page ? le
// moteur demande l'accord pour ce site) et `/browser/act` (le geste, avec l'endroit accordé). Les refus sont tenus ici, pas
// par la description de l'outil. Les phrases partent à l'agent : elles sont en anglais et disent quoi faire ensuite.
//
// Un geste vise un élément tenu par une poignée, liée à son document : si la page part ailleurs entre la vérification et le
// geste, la poignée est morte et rien n'arrive sur la page neuve. Les fonctions passées à `evaluate` sont jouées dans la
// page depuis leur texte : elles ne se servent de rien d'autre dans ce fichier.
import type { ElementHandle, Frame, Locator, Page } from "playwright-core"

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
/** Au-delà, un champ est caché sans être regardé. */
const MAX_CHAMPS = 200
const MAX_CADRES = 10
/** Plus courte, une valeur se confondrait avec le reste du texte ; son champ, lui, est toujours caché. */
const MIN_VALEUR = 3
const DELAI_GESTE = 5_000
const DELAI_VISEE = 1_000
const DELAI_RELEVE = 10_000
const CACHE = "[hidden]"

/** Mots de passe, codes à usage unique et cartes de paiement. */
const SECRETS = [
  'input[type="password"]',
  '[autocomplete~="current-password" i]',
  '[autocomplete~="new-password" i]',
  '[autocomplete~="one-time-code" i]',
  '[autocomplete*="cc-" i]',
].join(", ")

export class Refus extends Error {}

const AUCUNE = "No page is open in the Integrated Browser for this conversation. Open one with browser_open first."
const TOMBEE = "The page stopped working. Open it again with browser_open."
const PAS_CHARGEE = "No web page is loaded in the Integrated Browser. Open one with browser_open."
const AILLEURS = "The page moved to another site before the action. Nothing was done. Use read again."
const RECHARGEE = "The page changed before the action. Nothing was done. Use read again to get new refs."
const PERIME = "This ref is not in the last snapshot of the page, or the element is gone. Use read again to get new refs."
const CADRE = "This element belongs to a frame of another site. Acting there is not allowed."
const CONTIENT = "This element holds a frame, so the click could reach another site. Click a precise element instead."
const FICHIER = "File fields are never allowed. Ask the user to choose the file."
const SECRET = "Password and payment fields are not allowed on a public site. Ask the user to fill them in."
const ARRETE = "The action was stopped by the user."
const ILLISIBLE = "The page kept changing and could not be read. Use read again."
const FAIT = "The action was done, but the page could not be read afterwards. Use read to see the result."

export type Onglet = {
  page: Page
  browserId: string
  /** L'état vivant du courtier : la navigation change à chaque document neuf. */
  etat: { readonly navigation: number; readonly logs?: string[] }
  tombee: boolean
  photographier: (masques: Locator[]) => Promise<Buffer>
}

type Lieu = { browserId: string; origin: string; local: boolean; navigation: number }
type Geste = Omit<Lieu, "local"> & { action: Action; ref?: string; text?: string }
type Rendu = {
  url: string
  title?: string
  snapshot: string
  truncated: boolean
  errors: string[]
  moved?: string
  screenshot?: string
  mime?: "image/jpeg"
}
type Poignee = ElementHandle<Node>
type Secrets = { valeurs: string[]; complet: boolean }

/** Ce que l'agent a vu en dernier de chaque page : les repères qu'il peut viser, et les messages déjà rendus. */
const suivis = new WeakMap<Page, { navigation: number; reperes: Set<string>; journal: string[] }>()

export async function traiter(
  chemin: "/browser/where" | "/browser/act",
  onglet: Onglet | undefined,
  corps: unknown,
  arret: AbortSignal,
): Promise<Lieu | Rendu> {
  if (!onglet) throw new Refus(AUCUNE)
  if (chemin === "/browser/where") return situer(onglet)
  const geste = lire(corps)
  verifier(onglet, geste, arret)
  const avant = await relireSecrets(onglet.page)
  if (geste.action !== "read") await jouer(onglet, geste, arret)
  return rendre(onglet, geste, avant)
}

/** Où est vraiment la page : l'adresse que tient Chrome, pas celle qu'on lui a demandée. */
function situer({ page, browserId, etat, tombee }: Onglet): Lieu {
  if (tombee) throw new Refus(TOMBEE)
  const url = URL.parse(page.url())
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new Refus(PAS_CHARGEE)
  return { browserId, origin: url.origin, local: estLocale(url), navigation: etat.navigation }
}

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
  return { action, origin, browserId, navigation, ref, text }
}

function exiger(action: Action, ref?: string, text?: string): void {
  if (["click", "fill", "select"].includes(action) && !ref) throw new Refus(`The ${action} action needs a ref.`)
  if (["fill", "select"].includes(action) && text === undefined) throw new Refus(`The ${action} action needs text.`)
  if (action === "press" && !TOUCHES.has(text ?? "")) throw new Refus(`Allowed keys: ${[...TOUCHES].join(", ")}.`)
}

/** La page est-elle encore celle de l'accord ? Rejoué juste avant chaque geste. */
function verifier(onglet: Onglet, geste: Geste, arret: AbortSignal): void {
  if (arret.aborted) throw new Refus(ARRETE)
  const ici = situer(onglet)
  if (ici.origin !== geste.origin) throw new Refus(AILLEURS)
  if (geste.action === "read") return
  if (ici.browserId !== geste.browserId || ici.navigation !== geste.navigation) throw new Refus(RECHARGEE)
}

async function jouer(onglet: Onglet, geste: Geste, arret: AbortSignal): Promise<void> {
  try {
    const cible = geste.ref ? await viser(onglet, geste.ref) : undefined
    if (cible) await juger(cible, onglet.page, geste)
    if (geste.action === "press" || geste.action === "fill") {
      await cible?.focus()
      await jugerLeFocus(onglet.page, geste)
    }
    verifier(onglet, geste, arret)
    await agir(onglet.page, geste, cible)
  } catch (panne) {
    throw panne instanceof Refus ? panne : new Refus(expliquer(panne))
  }
}

async function agir(page: Page, { action, text = "" }: Geste, cible: Poignee | undefined): Promise<void> {
  const options = { timeout: DELAI_GESTE }
  if (action === "press") return page.keyboard.press(text)
  if (action === "click") return cible?.click(options)
  if (action === "fill") return cible?.fill(text, options)
  await cible?.selectOption(text, options)
}

async function viser({ page, etat }: Onglet, ref: string): Promise<Poignee> {
  const suivi = suivis.get(page)
  if (!suivi || suivi.navigation !== etat.navigation || !suivi.reperes.has(ref)) throw new Refus(PERIME)
  const cible = await page
    .getByRef(ref)
    .elementHandle({ timeout: DELAI_VISEE })
    .catch(() => null)
  if (!cible) throw new Refus(PERIME)
  return cible
}

async function juger(cible: Poignee, page: Page, geste: Geste): Promise<void> {
  if (!memeSite(await cible.ownerFrame(), geste.origin)) throw new Refus(CADRE)
  const nature = await cible.evaluate(decrire, SECRETS)
  if (nature.fichier) throw new Refus(FICHIER)
  if (geste.action === "click") {
    if (nature.cadre) throw new Refus(CONTIENT)
    return
  }
  if (nature.secret && !estLocale(URL.parse(page.url()))) throw new Refus(SECRET)
}

/** Une touche, ou un texte, va à l'élément qui a le focus : la page a pu le déplacer, jusque dans un cadre. */
async function jugerLeFocus(page: Page, geste: Geste): Promise<void> {
  let cadre: Frame = page.mainFrame()
  for (let profondeur = 0; profondeur < MAX_CADRES; profondeur++) {
    if (!memeSite(cadre, geste.origin)) throw new Refus(CADRE)
    const actif = (await cadre.evaluateHandle(leFocus)).asElement()
    if (!actif) return
    const dedans = await actif.contentFrame()
    if (!dedans) return juger(actif, page, geste)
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

/** Jouée dans la page. Une étiquette agit sur son champ : les deux sont jugés. */
function decrire(noeud: Node, secrets: string) {
  const element = noeud as Element // as : un repère et le focus désignent toujours un élément
  const cibles = [element, element.closest("label")?.control ?? element]
  const cadres = "iframe, frame, object, embed"
  return {
    fichier: cibles.some((cible) => cible.matches('input[type="file"]')),
    secret: cibles.some((cible) => cible.matches(secrets)),
    cadre: element.matches(cadres) || element.querySelector(cadres) !== null,
  }
}

/** Jouée dans la page. */
function leFocus() {
  let actif = document.activeElement
  while (actif?.shadowRoot?.activeElement) actif = actif.shadowRoot.activeElement
  return actif
}

/** Jouée dans la page : les valeurs des champs secrets, dans les composants web aussi. */
function valeursSecretes(secrets: string) {
  const racines: (Document | ShadowRoot)[] = [document]
  const valeurs: string[] = []
  for (const racine of racines) {
    for (const element of racine.querySelectorAll("*")) if (element.shadowRoot) racines.push(element.shadowRoot)
    for (const champ of racine.querySelectorAll(secrets)) {
      const valeur = "value" in champ ? champ.value : champ.textContent
      if (typeof valeur === "string" && valeur !== "") valeurs.push(valeur)
    }
  }
  return valeurs
}

async function relireSecrets(page: Page): Promise<Secrets> {
  const lus = await Promise.all(page.frames().map((cadre) => cadre.evaluate(valeursSecretes, SECRETS).catch(() => undefined)))
  return { valeurs: lus.flatMap((valeurs) => valeurs ?? []), complet: !lus.includes(undefined) }
}

/** Ce que l'agent voit après le geste. La page a pu partir : le contenu d'un autre site attend son propre accord. */
async function rendre(onglet: Onglet, geste: Geste, avant: Secrets): Promise<Rendu> {
  for (let essai = 0; essai < 2; essai++) {
    await onglet.page.waitForLoadState("domcontentloaded", { timeout: DELAI_GESTE }).catch(() => undefined)
    const lieu = situer(onglet)
    if (lieu.origin !== geste.origin) return partie(onglet, lieu.origin)
    const rendu = await relever(onglet, geste, avant).catch(() => undefined)
    const apres = situer(onglet)
    if (apres.origin !== geste.origin) return partie(onglet, apres.origin)
    if (!rendu || apres.navigation !== lieu.navigation) continue
    const reperes = new Set([...rendu.snapshot.matchAll(/\[ref=([A-Za-z0-9]+)\]/g)].map(([, ref]) => ref))
    suivis.set(onglet.page, { navigation: lieu.navigation, reperes, journal: [...(onglet.etat.logs ?? [])] })
    return rendu
  }
  throw new Refus(geste.action === "read" ? ILLISIBLE : FAIT)
}

function partie({ page }: Onglet, origine: string): Rendu {
  suivis.get(page)?.reperes.clear()
  return { url: origine, snapshot: "", truncated: false, errors: [], moved: origine }
}

async function relever({ page, etat, photographier }: Onglet, geste: Geste, avant: Secrets): Promise<Rendu> {
  const brut = await page.ariaSnapshot({ mode: "ai", timeout: DELAI_RELEVE })
  const titre = await page.title()
  const apres = await relireSecrets(page)
  const valeurs = [...avant.valeurs, ...apres.valeurs]
  const rienACacher = valeurs.length === 0 && avant.complet && apres.complet
  const cacher = censeur(valeurs)
  const { texte, coupe } = couper(cacher(rienACacher ? brut : await cacherLesChamps(page, brut)))
  const erreurs = nouvelles(suivis.get(page)?.journal ?? [], etat.logs ?? []).filter(estUneErreur)
  const rendu: Rendu = {
    url: cacher(page.url()).slice(0, MAX_ADRESSE),
    title: cacher(titre).slice(0, MAX_TITRE),
    snapshot: texte,
    truncated: coupe,
    errors: erreurs.slice(-MAX_ERREURS).map((erreur) => cacher(erreur).slice(0, MAX_ERREUR)),
  }
  if (geste.action !== "read") return rendu
  const masques = rienACacher ? [] : page.frames().map((cadre) => cadre.locator(SECRETS))
  const image = await photographier(masques).catch(() => undefined)
  if (!image || image.byteLength > MAX_IMAGE) return rendu
  return { ...rendu, screenshot: `data:image/jpeg;base64,${image.toString("base64")}`, mime: "image/jpeg" }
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
  const cachees = [...new Set(formes)].filter(({ length }) => length >= MIN_VALEUR).sort((a, b) => b.length - a.length)
  return (texte) => cachees.reduce((reste, forme) => reste.replaceAll(forme, CACHE), texte)
}

/** Une ligne de champ du relevé : retrait, guillemet de clé, rôle, nom, puis les attributs entre crochets. */
const CHAMP =
  /^\s*- ('?)(?:textbox|searchbox|combobox|spinbutton|slider|listbox)\b(?: "(?:[^"\\]|\\.)*")?((?: \[[^\]]*\])*)\1/

/** Cache le contenu de chaque champ secret, quelle que soit la façon dont le relevé l'écrit ; dans le doute, le cache. */
async function cacherLesChamps(page: Page, releve: string): Promise<string> {
  const rendu: string[] = []
  let retraitCache: number | undefined
  let vus = 0
  for (const ligne of releve.split("\n")) {
    const retrait = ligne.search(/\S/)
    if (retraitCache !== undefined && retrait > retraitCache) continue
    retraitCache = undefined
    const champ = CHAMP.exec(ligne)
    const rempli = champ !== null && champ[0].length < ligne.length
    if (champ && rempli && (++vus > MAX_CHAMPS || (await estSecret(page, champ[2])))) {
      retraitCache = retrait
      rendu.push(`${champ[0]}: ${CACHE}`)
      continue
    }
    rendu.push(ligne)
  }
  return rendu.join("\n")
}

async function estSecret(page: Page, attributs: string): Promise<boolean> {
  const ref = /\[ref=([A-Za-z0-9]+)\]/.exec(attributs)?.[1]
  if (!ref) return true
  return page
    .getByRef(ref)
    .evaluate((element, secrets) => element.matches(secrets), SECRETS, { timeout: DELAI_VISEE })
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

/** Une panne de Playwright en une phrase. Son journal répète le texte écrit : il ne sort jamais. */
function expliquer(panne: unknown): string {
  const message = panne instanceof Error ? panne.message : String(panne)
  if (/Timeout \d+ms exceeded/.test(message))
    return "The element did not respond: it may be hidden, disabled or covered by another one. Use read again."
  if (/has been closed/.test(message)) return TOMBEE
  if (/not attached|detached|destroyed|navigat/i.test(message)) return PERIME
  const [premiere = ""] = message.split(/\n|Call log:/)
  return `The action failed: ${premiere.replace(/^\w+\.\w+:\s*(?:Error:\s*)?/, "").slice(0, MAX_TITRE)}`
}
