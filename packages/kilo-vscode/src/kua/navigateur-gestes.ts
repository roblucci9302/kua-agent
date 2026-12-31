// kua_change: fichier de Kua. Ce que l'agent peut faire dans la page du navigateur intégré, et ce qui lui est refusé.
//
// Le courtier (`browser-broker.ts`) appelle `traiter` pour deux demandes du moteur : `/browser/where` (où est la page ? le
// moteur demande l'accord pour ce site) et `/browser/act` (le geste, avec l'endroit accordé). Les refus sont tenus ici, pas
// par la description de l'outil. Les phrases partent à l'agent : elles sont en anglais et disent quoi faire ensuite.
//
// La règle : sur un site public, l'agent lit et rien d'autre ; cliquer ou écrire n'existe que sur une application locale. Ni
// le contenu d'un cadre d'un autre site ni la valeur d'un champ secret ne sortent.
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
/** Au-delà, un champ ou un cadre du relevé est caché sans être regardé. */
const MAX_LIGNES_JUGEES = 200
const MAX_PROFONDEUR = 10
/** Les secrets gardés par page : au-delà, les plus anciens s'oublient. */
const MAX_SECRETS = 200
const MAX_VALEUR = 10_000
/** Plus courte, une valeur se confondrait avec le reste du texte ; son champ, lui, est toujours caché. */
const MIN_VALEUR = 3
const DELAI_GESTE = 5_000
const DELAI_VISEE = 1_000
const DELAI_RELEVE = 10_000
/** Le nom de l'élément visé, montré à l'utilisateur ; le moteur refuse plus long. */
const MAX_ELEMENT = 80
const CACHE = "[hidden]"
const ETRANGER = "- iframe: [content of another site, not shown]"

/** Mots de passe, codes à usage unique et cartes de paiement : ce que le site déclare, puis ce que le nom du champ dit. */
const SECRETS = [
  'input[type="password"]',
  '[autocomplete~="current-password" i]',
  '[autocomplete~="new-password" i]',
  '[autocomplete~="one-time-code" i]',
  '[autocomplete*="cc-" i]',
  ...["input", "textarea", "[contenteditable]"].flatMap((champ) =>
    ["name", "id", "autocomplete"].flatMap((attribut) =>
      ["pass", "pwd", "secret", "cvc", "cvv", "cardnumber", "card-number"].map((mot) => `${champ}[${attribut}*="${mot}" i]`),
    ),
  ),
].join(", ")

/** Tout ce qui peut porter un cadre. */
const CADRES = "iframe, frame, object, embed"

export class Refus extends Error {}

const AUCUNE = "No page is open in the Integrated Browser for this conversation. Open one with browser_open first."
const TOMBEE = "The page stopped working. Open it again with browser_open."
const PAS_CHARGEE = "No web page is loaded in the Integrated Browser. Open one with browser_open."
const AILLEURS = "The page moved to another site before the action. Nothing was done. Use read again."
const LECTURE = "This is a public site: you can only read it. The user can do this action themselves in the Integrated Browser."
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
  photographier: (masques: Locator[]) => Promise<Buffer>
  /** Le journal de l'extension, que l'agent ne lit pas. */
  noter: (detail: string) => void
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
  /** Le nom de l'élément visé, pris au relevé montré. */
  element?: string
}
type Poignee = ElementHandle<Node>

/** Ce que Kua retient d'une page : les repères que l'agent a vus en dernier, les messages déjà rendus, les secrets lus. */
type Suivi = {
  navigation: number
  reperes: Set<string>
  noms: Map<string, string>
  journal: string[]
  secrets: Set<string>
}
const suivis = new WeakMap<Page, Suivi>()

function suiviDe(page: Page): Suivi {
  const connu = suivis.get(page)
  if (connu) return connu
  const neuf: Suivi = { navigation: -1, reperes: new Set(), noms: new Map(), journal: [], secrets: new Set() }
  suivis.set(page, neuf)
  return neuf
}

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
  const lisible = await relireSecrets(onglet.page)
  if (geste.action === "read") return rendre(onglet, geste, lisible)
  // Lu avant le geste : le relevé d'après remplace les noms, et l'élément a pu disparaître.
  const nom = geste.ref ? suiviDe(onglet.page).noms.get(geste.ref) : undefined
  const saisie = await jouer(onglet, geste, arret)
  const rendu = await rendre(onglet, geste, lisible)
  return nom && !saisie ? { ...rendu, element: nom } : rendu
}

/** Où est vraiment la page : l'adresse que tient Chrome, pas celle qu'on lui a demandée. */
function situer({ page, browserId, etat, tombee }: Onglet): Lieu {
  if (tombee) throw new Refus(TOMBEE)
  const url = URL.parse(page.url())
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new Refus(PAS_CHARGEE)
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)
  return { browserId, origin: url.origin, local, navigation: etat.navigation }
}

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

/** La page est-elle encore celle de l'accord, et permet-elle ce geste ? Rejoué juste avant chaque geste. */
function verifier(onglet: Onglet, geste: Geste, arret: AbortSignal): void {
  if (arret.aborted) throw new Refus(ARRETE)
  const ici = situer(onglet)
  if (ici.origin !== geste.origin) throw new Refus(AILLEURS)
  if (geste.action === "read") return
  if (!ici.local) throw new Refus(LECTURE)
  if (ici.browserId !== geste.browserId || ici.navigation !== geste.navigation) throw new Refus(RECHARGEE)
}

/** Joue le geste. Rend vrai si le nom de l'élément visé contient ce qui est écrit dans un champ. */
async function jouer(onglet: Onglet, geste: Geste, arret: AbortSignal): Promise<boolean> {
  try {
    const cible = geste.ref ? await viser(onglet, geste.ref) : undefined
    if (cible) await juger(cible, onglet.page, geste)
    // La page peut gêner cette lecture : on y perd le nom montré, pas le geste.
    const saisie = cible ? await cible.evaluate(nommeParUneSaisie).catch(() => true) : false
    if (geste.action === "press" || geste.action === "fill") {
      await cible?.focus()
      await jugerLeFocus(onglet.page, geste)
    }
    verifier(onglet, geste, arret)
    await agir(onglet.page, geste, cible)
    return saisie
  } catch (panne) {
    throw panne instanceof Refus ? panne : new Refus(expliquer(panne, onglet.noter))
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

/** Une touche, ou un texte, va à l'élément qui a le focus : la page a pu le déplacer, jusque dans un cadre. */
async function jugerLeFocus(page: Page, geste: Geste): Promise<void> {
  let cadre: Frame = page.mainFrame()
  for (let profondeur = 0; profondeur < MAX_PROFONDEUR; profondeur++) {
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
function valeursSecretes(secrets: string) {
  const boutons = ["submit", "button", "reset", "image", "checkbox", "radio", "file"]
  const racines: (Document | ShadowRoot)[] = [document]
  const valeurs: string[] = []
  for (const racine of racines) {
    for (const element of racine.querySelectorAll("*")) if (element.shadowRoot) racines.push(element.shadowRoot)
    for (const champ of racine.querySelectorAll(secrets)) {
      if (boutons.includes(String("type" in champ ? champ.type : ""))) continue
      const valeur = "value" in champ ? champ.value : champ.textContent
      if (typeof valeur === "string" && valeur !== "") valeurs.push(valeur)
    }
  }
  return valeurs
}

/** Garde avec la page les secrets qu'elle montre maintenant. Rend faux si un cadre n'a pas pu être lu. */
async function relireSecrets(page: Page): Promise<boolean> {
  const lus = await Promise.all(page.frames().map((cadre) => cadre.evaluate(valeursSecretes, SECRETS).catch(() => undefined)))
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
    if (!rendu || apres.navigation !== lieu.navigation) continue
    const reperes = new Set([...rendu.snapshot.matchAll(/\[ref=([A-Za-z0-9]+)\]/g)].map(([, ref]) => ref))
    const journal = [...(onglet.etat.logs ?? [])]
    const noms = nomsDe(rendu.snapshot)
    Object.assign(suiviDe(onglet.page), { navigation: lieu.navigation, reperes, noms, journal } satisfies Partial<Suivi>)
    return rendu
  }
  throw new Refus(geste.action === "read" ? ILLISIBLE : FAIT)
}

/** Une ligne nommée du relevé : guillemet de clé, rôle, nom, puis les attributs entre crochets. */
const NOMMEE = /^\s*- ('?)[a-z]+ "((?:[^"\\]|\\.)*)"((?: \[[^\]]*\])*)/

/** Le nom de chaque repère du relevé montré, donc déjà caché et élagué. Jamais ce qui suit les attributs : la valeur. */
function nomsDe(releve: string): Map<string, string> {
  const noms = new Map<string, string>()
  for (const ligne of releve.split("\n")) {
    const lue = NOMMEE.exec(ligne)
    const ref = lue ? repere(lue[3]) : undefined
    if (!lue || !ref) continue
    // Une clé entre apostrophes double les siennes.
    const nom = lue[1] ? lue[2].replaceAll("''", "'") : lue[2]
    noms.set(ref, nom.replace(/\\(["\\])/g, "$1").slice(0, MAX_ELEMENT))
  }
  return noms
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
  const selecteur = [...(rienACacher ? [] : [SECRETS]), ...(etrangers.size > 0 ? [CADRES] : [])].join(", ")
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
