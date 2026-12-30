// kua_change: module de Kua : les Réglages de la complétion pendant la frappe. Leur état et leur jugement, sans éditeur.
// Les choix vivent dans un fichier à nous, dans le dossier de l'extension (`globalStorageUri`), jamais dans les réglages du
// projet : un projet ouvert ne peut pas rallumer la complétion. Pas dans `globalState`, que l'éditeur garde en un seul
// bloc : une autre fenêtre qui y écrit autre chose au même moment efface le choix. Fichier absent : réglages d'office ;
// illisible ou abîmé : éteint.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { z } from "zod"
import type { Silence } from "./completion-cadence"

const FICHIER = "kua-completion.json"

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

const choix = z.object({
  allumee: z.boolean().optional(),
  pause: pauseGardee.optional(),
  ecartes: z.array(nomDeFichier).optional(),
})
type Choix = z.infer<typeof choix>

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
/** Pourquoi le dernier geste n'a pas pris : nom refusé, liste pleine, ou écriture impossible. */
export type Avis = "refus" | "pleine" | "echec"
export type EtatCompletion =
  | { presente: false }
  | {
      presente: true
      allumee: boolean
      pause?: Pause
      ecartes: string[]
      etat?: EtatDit
      avis?: Avis
    }
/** `geste` : celui auquel la réponse répond. */
export type ReponseCompletion = {
  type: "kuaCompletionEtat"
  geste: MessageCompletion["geste"]
  completion: EtatCompletion
}

/** Un par fenêtre. Le fichier est relu à chaque question : les autres fenêtres y écrivent aussi. */
export class ReglagesCompletion {
  /** La pause « jusqu'à la fermeture de cette fenêtre » ne vit qu'ici. */
  private fenetre = false
  private readonly fichier: string

  constructor(dossier: string) {
    this.fichier = path.join(dossier, FICHIER)
  }

  private lire(): Choix {
    try {
      return choix.parse(JSON.parse(readFileSync(this.fichier, "utf8")))
    } catch (erreur) {
      if (erreur instanceof Error && "code" in erreur && erreur.code === "ENOENT") return {}
      return { allumee: false }
    }
  }

  /**
   * Relit puis écrit d'un coup (fichier voisin, renommé), sans attente entre les deux. Abîmé, le fichier est remplacé, et
   * reste éteint tant que le geste ne rallume pas. `false` : rien n'a été écrit. Ne lève pas.
   */
  private modifier(changer: (garde: Choix) => Choix): boolean {
    const voisin = `${this.fichier}.${process.pid}.tmp`
    try {
      mkdirSync(path.dirname(this.fichier), { recursive: true })
      writeFileSync(voisin, JSON.stringify(changer(this.lire())))
      renameSync(voisin, this.fichier)
      return true
    } catch (erreur) {
      console.warn("[Kua] complétion : réglage non écrit :", String(erreur))
      try {
        rmSync(voisin, { force: true })
      } catch {
        // Le dossier refuse aussi le ménage : le geste est déjà dit raté.
      }
      return false
    }
  }

  allumee(): boolean {
    return this.lire().allumee ?? true
  }

  allumer(valeur: boolean): boolean {
    return this.modifier((garde) => ({ ...garde, allumee: valeur }))
  }

  pause(): Pause | undefined {
    if (this.fenetre) return {}
    const gardee = this.lire().pause
    if (!gardee) return undefined
    const { jusqua, duree } = gardee
    const reste = jusqua - Date.now()
    if (reste <= 0) return undefined
    if (reste <= duree) return { jusqua }
    // L'horloge de l'ordinateur a reculé : la pause reprend sa durée, à compter de maintenant, et pas davantage.
    const borne = Date.now() + duree
    this.modifier((garde) => ({ ...garde, pause: { jusqua: borne, duree } }))
    return { jusqua: borne }
  }

  suspendre(duree: keyof typeof DUREES | "fenetre"): boolean {
    if (duree === "fenetre") {
      this.fenetre = true
      return true
    }
    const pause = { jusqua: Date.now() + DUREES[duree], duree: DUREES[duree] }
    return this.modifier((garde) => ({ ...garde, pause }))
  }

  reprendre(): boolean {
    this.fenetre = false
    if (!this.lire().pause) return true
    return this.modifier(({ pause: _, ...reste }) => reste)
  }

  ecartes(): string[] {
    return this.lire().ecartes ?? []
  }

  /** `undefined` : le nom est dans la liste. */
  ecarter(saisie: string): Avis | undefined {
    const nom = nomDeFichier.safeParse(saisie)
    if (!nom.success) return "refus"
    const liste = this.ecartes()
    if (liste.includes(nom.data)) return undefined
    if (liste.length >= ECARTES_MAX) return "pleine"
    const ecrit = this.modifier((garde) => ({ ...garde, ecartes: [...(garde.ecartes ?? []), nom.data] }))
    return ecrit ? undefined : "echec"
  }

  retirer(nom: string): boolean {
    return this.modifier((garde) => ({ ...garde, ecartes: (garde.ecartes ?? []).filter((un) => un !== nom) }))
  }

  /** Peut-on demander ou montrer la suite d'un fichier ? `chemins` : ses noms, celui écrit et celui du disque. */
  permet(...chemins: string[]): boolean {
    if (!this.allumee() || this.pause()) return false
    const noms = chemins.map((chemin) => chemin.split(/[\/\\]/).at(-1)?.toLowerCase() ?? "")
    return !this.ecartes().some((ecarte) => {
      // « md » sans point : le fichier de ce nom, et l'extension du même nom.
      const cherche = ecarte.toLowerCase()
      const fin = cherche.startsWith(".") ? cherche : `.${cherche}`
      return noms.some((nom) => nom === cherche || nom.endsWith(fin))
    })
  }
}
