// kua_change: décor des essais du navigateur intégré. Une fausse page de Playwright bâtie sur un vrai DOM (happy-dom), et le
// vrai courtier joint par HTTP. Les fonctions que Kua joue dans la page y sont rejouées depuis leur texte, comme le fait
// Playwright : une fonction qui s'appuierait sur le reste du module échouerait ici aussi.
import { Window, type HTMLElement as Element } from "happy-dom"
import { BrowserBroker, type BrowserBrokerOptions } from "../../../src/services/browser-automation/browser-broker"

type Geste = { geste: string; ref?: string; valeur?: string }
type Attente = { timeout?: number }
type Fonction = (...arguments_: never[]) => unknown
export type Options = NonNullable<Parameters<NonNullable<BrowserBrokerOptions["launch"]>>[0]>

/** Rejoue dans la fenêtre `fenetre` une fonction écrite pour la page. */
const jouer = (fenetre: Window, fonction: Fonction, ...valeurs: unknown[]): unknown =>
  new Function("document", "window", `return (${fonction.toString()})`)(fenetre.document, fenetre)(...valeurs)

export class FauxCadre {
  readonly fenetre: Window
  parent: FauxCadre | null = null
  constructor(
    public adresse: string,
    html: string,
    private readonly page: () => FaussePage,
  ) {
    this.fenetre = new Window({ url: "http://localhost:3000/" })
    this.fenetre.document.body.innerHTML = html
  }
  /** L'élément qui porte ce cadre quand il est rangé dans un composant web, où une recherche ordinaire ne le trouve pas. */
  element?: Element
  url = () => this.adresse
  parentFrame = () => this.parent
  frameElement = async () => {
    const rang = this.page().cadres.indexOf(this) - 1
    const element = this.element ?? this.parent?.fenetre.document.querySelector(`[data-cadre="${rang}"]`)
    if (!this.parent || !element) throw new Error("Frame has been detached.")
    return this.page().poignee(element as Element, this.parent) // as : le DOM d'essai ne porte que des éléments HTML
  }
  evaluate = async (fonction: Fonction, valeur?: unknown) => jouer(this.fenetre, fonction, valeur)
  evaluateHandle = async (fonction: Fonction, valeur?: unknown) => {
    const rendu = jouer(this.fenetre, fonction, valeur) as Element | null // as : la fonction rend un élément ou rien
    return { asElement: () => (rendu ? this.page().poignee(rendu, this) : null) }
  }
  locator = (selecteur: string) => ({ cadre: this, selecteur })
}

type Contenu = {
  html: string
  /** Les cadres de la page, dans l'ordre de leurs `<iframe data-cadre="0">`. */
  cadres?: { url: string; html: string }[]
  titre?: string
  /** Remplace le relevé calculé. */
  releve?: () => string
}

const ROLES: Record<string, string> = { A: "link", BUTTON: "button", SELECT: "combobox", IFRAME: "iframe" }

export class FaussePage {
  readonly journal: Geste[] = []
  /** Le temps laissé à l'élément pour répondre, geste par geste. */
  readonly delais: (number | undefined)[] = []
  readonly photos: { mask?: { cadre: FauxCadre; selecteur: string }[] }[] = []
  readonly ecoutes = new Map<string, ((valeur: unknown) => void)[]>()
  readonly principal: FauxCadre
  readonly cadres: FauxCadre[]
  titre: string
  releve?: () => string
  /** Joué au début de chaque geste : ce que ferait la page, ou une panne de Playwright. */
  surGeste?: (geste: Geste) => void | Promise<void>
  constructor(contenu: Contenu) {
    this.titre = contenu.titre ?? "Mon application"
    this.releve = contenu.releve
    this.principal = new FauxCadre("about:blank", contenu.html, () => this)
    const enfants = (contenu.cadres ?? []).map(({ url, html }) => new FauxCadre(url, html, () => this))
    for (const enfant of enfants) enfant.parent = this.principal
    this.cadres = [this.principal, ...enfants]
  }

  url = () => this.principal.adresse
  title = async () => this.titre
  mainFrame = () => this.principal
  frames = () => this.cadres
  viewportSize = () => ({ width: 1280, height: 720 })
  waitForLoadState = async () => undefined
  off = () => undefined
  on = (type: string, ecoute: (valeur: unknown) => void) => {
    this.ecoutes.set(type, [...(this.ecoutes.get(type) ?? []), ecoute])
  }
  emettre(type: string, valeur?: unknown) {
    for (const ecoute of this.ecoutes.get(type) ?? []) ecoute(valeur)
  }
  erreur = (texte: string) => this.emettre("console", { type: () => "error", text: () => texte })
  goto = async (adresse: string) => {
    this.principal.adresse = adresse
  }
  reload = async () => undefined
  screenshot = async (options: { mask?: { cadre: FauxCadre; selecteur: string }[] }) => {
    this.photos.push(options)
    return Buffer.from("image")
  }
  keyboard = {
    press: async (touche: string) => {
      await this.noter({ geste: "press", valeur: touche })
    },
  }

  /** Le relevé, à la façon de Playwright : `- rôle "nom" [ref=e1]: valeur`, chaque cadre rangé sous son `iframe`. */
  ariaSnapshot = async () => (this.releve ? this.releve() : this.relever(this.principal, "").join("\n"))
  private relever(cadre: FauxCadre, retrait: string): string[] {
    return [...cadre.fenetre.document.querySelectorAll("[aria-label]")].flatMap((element) => {
      const rang = element.getAttribute("data-cadre")
      const dedans = rang === null ? undefined : this.cadres[Number(rang) + 1]
      const contenu = dedans ? this.relever(dedans, `${retrait}  `) : []
      return [`${retrait}${ligne(element)}${contenu.length ? ":" : ""}`, ...contenu]
    })
  }
  getByRef = (ref: string) => {
    const trouver = () => {
      for (const cadre of this.cadres) {
        const element = cadre.fenetre.document.querySelector(`[data-ref="${ref}"]`)
        if (element) return this.poignee(element as Element, cadre) // as : le DOM d'essai ne porte que des éléments HTML
      }
      throw new Error(`locator.elementHandle: Timeout 1000ms exceeded.\nCall log:\n  - waiting for ${ref}`)
    }
    return {
      elementHandle: async () => trouver(),
      evaluate: async (fonction: Fonction, valeur?: unknown) => trouver().evaluate(fonction, valeur),
    }
  }

  poignee(element: Element, cadre: FauxCadre) {
    const ref = element.getAttribute("data-ref") ?? undefined
    const poignee = {
      element,
      asElement: () => poignee,
      ownerFrame: async () => cadre,
      contentFrame: async () =>
        element.tagName === "IFRAME" ? (this.cadres[Number(element.getAttribute("data-cadre")) + 1] ?? null) : null,
      // Comme Playwright : une poignée donnée en argument arrive dans la page sous la forme de son élément.
      evaluate: async (fonction: Fonction, valeur?: unknown) =>
        jouer(cadre.fenetre, fonction, element, (valeur as { element?: Element } | undefined)?.element ?? valeur), // as : essai
      focus: async () => element.focus(),
      click: (options?: Attente) => {
        this.delais.push(options?.timeout)
        return this.noter({ geste: "click", ref })
      },
      fill: async (texte: string, options?: Attente) => {
        this.delais.push(options?.timeout)
        await this.noter({ geste: "fill", ref, valeur: texte })
        Object.assign(element, { value: texte })
      },
      selectOption: async (texte: string, options?: Attente) => {
        this.delais.push(options?.timeout)
        await this.noter({ geste: "select", ref, valeur: texte })
        return [texte]
      },
    }
    return poignee
  }

  private async noter(geste: Geste) {
    await this.surGeste?.(geste)
    this.journal.push(geste)
  }
}

/** Une ligne du relevé pour un élément nommé. Sans `data-ref`, l'élément n'a pas de repère. */
function ligne(element: { tagName: string; getAttribute(nom: string): string | null }) {
  const role = ROLES[element.tagName] ?? (element.tagName === "INPUT" ? "textbox" : "generic")
  const ref = element.getAttribute("data-ref")
  const valeur = "value" in element && role === "textbox" ? String(element.value) : ""
  return `- ${role} "${element.getAttribute("aria-label")}"${ref ? ` [ref=${ref}]` : ""}${valeur ? `: ${valeur}` : ""}`
}

export type Reponse = { statut: number; corps: Record<string, unknown> & { error?: string; snapshot?: string } }
const DOSSIER = "/tmp/projet"

/** Le vrai courtier, un faux Chrome qui sert les pages de la file, et les demandes telles que le moteur les envoie. */
export async function monter(options: Partial<BrowserBrokerOptions> = {}) {
  const file: FaussePage[] = []
  const lancements: { options: Options; ferme: boolean; tomber: () => void }[] = []
  const courtier = new BrowserBroker({
    log: () => {},
    network: async () => ({ active: true, authorize: () => undefined, close: async () => undefined }),
    launch: async (recues) => {
      const ecoutes: (() => void)[] = []
      const lancement = { options: recues, ferme: false, tomber: () => ecoutes.forEach((ecoute) => ecoute()) }
      lancements.push(lancement)
      return {
        newContext: async () => {
          if (lancement.ferme) throw new Error("Target page, context or browser has been closed")
          return {
            newPage: async () => file.shift() ?? new FaussePage({ html: "" }),
            newCDPSession: async () => ({
              send: async () => ({ targetInfo: { targetId: "cible" } }),
              detach: async () => undefined,
            }),
            close: async () => undefined,
          }
        },
        close: async () => {
          lancement.ferme = true
          lancement.tomber()
        },
        on: (_type: string, ecoute: () => void) => ecoutes.push(ecoute),
      } as never // as : un faux navigateur, réduit à ce que le courtier appelle
    },
    ...options,
  })
  const env = await courtier.env()

  /** Les billets donnés par le courtier, un par carte. */
  const billets: unknown[] = []
  const poster = async (chemin: string, corps: unknown, suite: RequestInit = {}): Promise<Reponse> => {
    const reponse = await fetch(`${env.KILO_BROWSER_BROKER_URL}${chemin}`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.KILO_BROWSER_BROKER_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(corps),
      ...suite,
    })
    const lue: Reponse = { statut: reponse.status, corps: (await reponse.json()) as Reponse["corps"] } // as : lu par les essais
    if (chemin === "/browser/where" && lue.corps.billet) billets.push(lue.corps.billet)
    return lue
  }
  const qui = (session: string) => ({ sessionID: session, directory: DOSSIER })

  return {
    courtier,
    billets,
    lancements,
    poster,
    qui,
    file,
    ou: (session: string, geste: Record<string, unknown> = {}) => poster("/browser/where", { ...qui(session), ...geste }),
    /** Un geste sur un site public, comme le moteur : dire lequel, attendre le clic (`pendant`), puis l'envoyer. */
    async accorder(session: string, geste: Record<string, unknown>, pendant?: () => unknown): Promise<Reponse> {
      const demande = await poster("/browser/where", { ...qui(session), ...geste })
      if (demande.statut !== 200) return demande
      await pendant?.()
      const { browserId, origin, navigation, billet: accord } = demande.corps
      return poster("/browser/act", { ...qui(session), ...geste, browserId, origin, navigation, accord })
    },
    async ouvrir(session: string, page: FaussePage, url = "http://localhost:3000/") {
      file.push(page)
      const { statut, corps } = await poster("/browser/open", { ...qui(session), url })
      if (statut !== 200) throw new Error(`page non ouverte : ${corps.error}`)
      return page
    },
    /** Un geste comme le moteur l'envoie : l'endroit accordé d'abord (ou `accorde`), le geste ensuite. */
    async agir(session: string, geste: Record<string, unknown>, accorde?: Record<string, unknown>) {
      const ici = accorde ?? (await poster("/browser/where", qui(session))).corps
      return poster("/browser/act", { ...qui(session), ...ici, ...geste })
    },
  }
}
export type Montage = Awaited<ReturnType<typeof monter>>
