// kua_change: module de Kua (« la complétion pendant la frappe ») : quand une demande peut partir, et quand on se tait.
// Ne dépend ni de l'éditeur ni de Kilo ; éprouvé à travers completion.ts (tests/unit/kua/completion-editeur.test.ts).

/** Demandes en route au-delà de celles dont la réponse peut paraître : une qui a passé son temps. */
const PERIMEES_MAX = 1
/** Passé ce temps, la réponse ne s'affiche plus et la demande suivante peut partir. La demande, elle, n'est pas coupée. */
const PEREMPTION_MS = 2_000
/** Limite atteinte (402) ou fournisseur fermé (424) chez notre serveur. */
const SILENCE_MS = 10 * 60_000

export type Place = {
  /** La demande a attendu qu'une place se libère. */
  attendue: boolean
  /** Tenue quand le temps est passé. */
  perimee: Promise<void>
  estPerimee: () => boolean
  /** La réponse est là : `false` si son temps est passé, ou si une demande partie après elle a déjà paru. */
  paraitre: () => boolean
  /** La demande est finie, ou rien n'est parti. */
  rendre: () => void
}

export class Places {
  private enRoute = 0
  /** Les demandes en route dont la réponse peut encore paraître. */
  private readonly recentes = new Set<Place>()
  /** L'ordre de départ, et celui de la dernière réponse parue. */
  private parties = 0
  private parue = 0
  /** La seule qui attend : une frappe plus neuve la remplace. */
  private suivante: ((place: Place | undefined) => void) | undefined
  private readonly minuteries = new Set<ReturnType<typeof setTimeout>>()

  /** `vivantes` : combien de réponses en route peuvent paraître. */
  constructor(private readonly vivantes = 1) {}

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

  /** Une demande peut partir tout de suite. */
  libre() {
    return this.recentes.size < this.vivantes && this.enRoute < this.vivantes + PERIMEES_MAX
  }

  private occuper(attendue: boolean): Place {
    const temps = Promise.withResolvers<void>()
    let passee = false
    let rendue = false
    const rang = ++this.parties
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
      paraitre: () => {
        if (passee || rang < this.parue) return false
        this.parue = rang
        return true
      },
      rendre: () => {
        if (rendue) return
        rendue = true
        clearTimeout(minuterie)
        this.minuteries.delete(minuterie)
        this.enRoute--
        this.quitter(place)
      },
    }
    this.recentes.add(place)
    return place
  }

  private quitter(place: Place) {
    this.recentes.delete(place)
    const servir = this.suivante
    if (!servir || !this.libre()) return
    this.suivante = undefined
    servir(this.occuper(true))
  }
}

export type Silence = { motif: "limite" | "ferme"; jusqua: number }

export class Silences {
  private courant: Silence | undefined
  /** Change à chaque reprise : la réponse d'une demande partie avant ne compte plus. */
  tour = 0

  lire(): Silence | undefined {
    // L'horloge de l'ordinateur peut reculer : il ne reste jamais plus que la durée d'un silence.
    const reste = this.courant ? this.courant.jusqua - Date.now() : 0
    if (reste <= 0 || reste > SILENCE_MS) this.courant = undefined
    return this.courant
  }

  /** `true` : ce statut fait taire. Les autres (429, 5xx…) restent au recul de Kilo. */
  noter(statut: number | null): boolean {
    // Un 402 peut être passager : notre serveur compte les demandes encore en route. Redemander ne coûte rien.
    if (statut !== 402 && statut !== 424) return false
    this.courant = { motif: statut === 402 ? "limite" : "ferme", jusqua: Date.now() + SILENCE_MS }
    return true
  }

  lever(): void {
    this.tour++
    this.courant = undefined
  }
}
