// kua_change: module de Kua (« la complétion pendant la frappe ») : quand une demande peut partir, et quand on se tait.
// Ne dépend ni de l'éditeur ni de Kilo ; éprouvé à travers completion.ts (tests/unit/kua/completion-editeur.test.ts).

/** Demandes en route par fenêtre : la récente, et une qui a passé son temps. */
const EN_ROUTE_MAX = 2
/** Passé ce temps, la réponse ne s'affiche plus et la demande suivante peut partir. La demande, elle, n'est pas coupée. */
const PEREMPTION_MS = 2_000
/** Fournisseur fermé chez notre serveur (424). */
const FERME_MS = 10 * 60_000

export type Place = {
  /** La demande a attendu qu'une place se libère. */
  attendue: boolean
  /** Tenue quand le temps est passé. */
  perimee: Promise<void>
  estPerimee: () => boolean
  /** La demande est finie, ou rien n'est parti. */
  rendre: () => void
}

export class Places {
  private enRoute = 0
  /** La demande en route dont la réponse peut encore paraître : une seule à la fois. */
  private recente: Place | undefined
  /** La seule qui attend : une frappe plus neuve la remplace. */
  private suivante: ((place: Place | undefined) => void) | undefined
  private readonly minuteries = new Set<ReturnType<typeof setTimeout>>()

  /** `undefined` : remplacée pendant l'attente, rien ne doit partir. */
  prendre(): Promise<Place | undefined> {
    if (this.libre()) return Promise.resolve(this.occuper(false))
    this.suivante?.(undefined)
    return new Promise((servir) => {
      this.suivante = servir
    })
  }

  fermer(): void {
    for (const minuterie of this.minuteries) clearTimeout(minuterie)
    this.minuteries.clear()
    this.suivante?.(undefined)
    this.suivante = undefined
  }

  private libre() {
    return this.recente === undefined && this.enRoute < EN_ROUTE_MAX
  }

  private occuper(attendue: boolean): Place {
    const temps = Promise.withResolvers<void>()
    let passee = false
    let rendue = false
    this.enRoute++
    const minuterie = setTimeout(() => {
      this.minuteries.delete(minuterie)
      passee = true
      temps.resolve()
      this.quitter(place)
    }, PEREMPTION_MS)
    this.minuteries.add(minuterie)
    const place: Place = {
      attendue,
      perimee: temps.promise,
      estPerimee: () => passee,
      rendre: () => {
        if (rendue) return
        rendue = true
        clearTimeout(minuterie)
        this.minuteries.delete(minuterie)
        this.enRoute--
        this.quitter(place)
      },
    }
    this.recente = place
    return place
  }

  private quitter(place: Place) {
    if (this.recente === place) this.recente = undefined
    const servir = this.suivante
    if (!servir || !this.libre()) return
    this.suivante = undefined
    servir(this.occuper(true))
  }
}

export type Silence = { motif: "limite" | "ferme"; jusqua: number }

/** La limite du jour repart à minuit UTC. */
function minuitSuivant(maintenant: number) {
  const jour = new Date(maintenant)
  return Date.UTC(jour.getUTCFullYear(), jour.getUTCMonth(), jour.getUTCDate() + 1)
}

export class Silences {
  private courant: Silence | undefined
  /** Change à chaque reprise : la réponse d'une demande partie avant ne compte plus. */
  tour = 0

  lire(): Silence | undefined {
    if (this.courant && Date.now() >= this.courant.jusqua) this.courant = undefined
    return this.courant
  }

  /** `true` : ce statut fait taire. Les autres (429, 5xx…) restent au recul de Kilo. */
  noter(statut: number | null): boolean {
    if (statut === 402) this.courant = { motif: "limite", jusqua: minuitSuivant(Date.now()) }
    else if (statut === 424) this.courant = { motif: "ferme", jusqua: Date.now() + FERME_MS }
    else return false
    return true
  }

  lever(): void {
    this.tour++
    this.courant = undefined
  }
}
