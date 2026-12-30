// kua_change: module de Kua : les Réglages de la complétion pendant la frappe. Leur état et leur jugement, sans éditeur.
// Les choix sont gardés par l'extension (`globalState`), jamais dans les réglages du projet : un projet ouvert ne peut pas
// rallumer la complétion. Une valeur illisible vaut le réglage d'office, sauf l'interrupteur : illisible vaut éteint.
import { z } from "zod"
import type { Silence } from "./completion-cadence"

const CLES = {
  allumee: "kua.completion.allumee",
  pause: "kua.completion.pause",
  ecartes: "kua.completion.ecartes",
} as const

const DUREES = { "10min": 10 * 60_000, "1h": 60 * 60_000 } as const
const NOM_MAX = 100
const ECARTES_MAX = 100

const pauseGardee = z.object({ jusqua: z.number(), duree: z.union([z.literal(DUREES["10min"]), z.literal(DUREES["1h"])]) })
/** Une extension (`.md`) ou un nom de fichier : ni dossier, ni étoile. */
const nomDeFichier = z
  .string()
  .trim()
  .min(1)
  .max(NOM_MAX)
  .regex(/^[^\/\\*?\x00-\x1f]+$/)
  .refine((nom) => nom !== "." && nom !== "..")

export const messageCompletion = z.discriminatedUnion("geste", [
  z.object({ type: z.literal("kuaCompletion"), geste: z.literal("lire") }),
  z.object({ type: z.literal("kuaCompletion"), geste: z.literal("allumer"), valeur: z.boolean() }),
  z.object({ type: z.literal("kuaCompletion"), geste: z.literal("pause"), valeur: z.enum(["10min", "1h", "fenetre"]) }),
  z.object({ type: z.literal("kuaCompletion"), geste: z.literal("reprendre") }),
  // Le nom est jugé ensuite : la page dit à l'utilisateur ce qui ne va pas.
  z.object({ type: z.literal("kuaCompletion"), geste: z.literal("ecarter"), valeur: z.string() }),
  z.object({ type: z.literal("kuaCompletion"), geste: z.literal("retirer"), valeur: z.string() }),
])

export type MessageCompletion = z.infer<typeof messageCompletion>
/** `jusqua` absent : jusqu'à la fermeture de la fenêtre. */
export type Pause = { jusqua?: number }
/** Ce qu'il y a à dire ; rien à dire : absent. */
export type EtatDit = Silence | { motif: "modele" }
export type EtatCompletion =
  | { presente: false }
  | {
      presente: true
      allumee: boolean
      pause?: Pause
      ecartes: string[]
      etat?: EtatDit
      /** Le nom saisi a été refusé. */
      refus?: boolean
    }
export type ReponseCompletion = { type: "kuaCompletionEtat"; completion: EtatCompletion }

export type Memoire = {
  get(cle: string): unknown
  update(cle: string, valeur: unknown): PromiseLike<void>
}

/** Un par fenêtre. La mémoire est relue à chaque question : les autres fenêtres y écrivent aussi. */
export class ReglagesCompletion {
  /** La pause « jusqu'à la fermeture de cette fenêtre » ne vit qu'ici. */
  private fenetre = false

  constructor(private readonly memoire: Memoire) {}

  allumee(): boolean {
    const garde = this.memoire.get(CLES.allumee)
    return garde === undefined || garde === true
  }

  async allumer(valeur: boolean) {
    await this.memoire.update(CLES.allumee, valeur)
  }

  pause(): Pause | undefined {
    if (this.fenetre) return {}
    const lue = pauseGardee.safeParse(this.memoire.get(CLES.pause))
    if (!lue.success) return undefined
    const { jusqua, duree } = lue.data
    const reste = jusqua - Date.now()
    if (reste <= 0) return undefined
    if (reste <= duree) return { jusqua }
    // L'horloge de l'ordinateur a reculé : la pause reprend sa durée, à compter de maintenant, et pas davantage.
    const borne = Date.now() + duree
    void this.memoire.update(CLES.pause, { jusqua: borne, duree })
    return { jusqua: borne }
  }

  async suspendre(duree: keyof typeof DUREES | "fenetre") {
    if (duree === "fenetre") {
      this.fenetre = true
      return
    }
    await this.memoire.update(CLES.pause, { jusqua: Date.now() + DUREES[duree], duree: DUREES[duree] })
  }

  async reprendre() {
    this.fenetre = false
    await this.memoire.update(CLES.pause, undefined)
  }

  ecartes(): string[] {
    const lus = z.array(z.unknown()).safeParse(this.memoire.get(CLES.ecartes))
    if (!lus.success) return []
    return lus.data.flatMap((un) => nomDeFichier.safeParse(un).data ?? [])
  }

  /** `false` : nom refusé, ou liste pleine. */
  async ecarter(saisie: string): Promise<boolean> {
    const nom = nomDeFichier.safeParse(saisie)
    const liste = this.ecartes()
    if (!nom.success || liste.length >= ECARTES_MAX) return false
    if (!liste.includes(nom.data)) await this.memoire.update(CLES.ecartes, [...liste, nom.data])
    return true
  }

  async retirer(nom: string) {
    await this.memoire.update(
      CLES.ecartes,
      this.ecartes().filter((un) => un !== nom),
    )
  }

  /** Peut-on demander ou montrer la suite d'un fichier ? `chemins` : ses noms, celui écrit et celui du disque. */
  permet(...chemins: string[]): boolean {
    if (!this.allumee() || this.pause()) return false
    const noms = chemins.map((chemin) => chemin.split(/[\/\\]/).at(-1)?.toLowerCase() ?? "")
    return !this.ecartes().some((ecarte) => {
      const cherche = ecarte.toLowerCase()
      return noms.some((nom) => (cherche.startsWith(".") ? nom.endsWith(cherche) : nom === cherche))
    })
  }
}
