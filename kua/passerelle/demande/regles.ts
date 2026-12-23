// Petites règles qui reconstruisent un corps de demande : ce qui n'est pas permis n'est pas recopié.
import { majorerJetons } from "../jetons.ts"
import type { Objet } from "../types.ts"

export type Raison = "corps" | "champ" | "outil" | "piece"

export class RefusDemande extends Error {
  readonly raison: Raison
  constructor(raison: Raison) {
    super(raison)
    this.raison = raison
  }
}

/** Ce que la relecture apprend de la demande, sans jamais en garder de texte. */
export type Contexte = {
  champsRetires: number
  images: number
  /** Ce que le base64 des images pèserait comme texte : retiré de l'estimation, où elles ont leur forfait. */
  jetonsImages: number
  octetsImages: number
  /** Un cache d'une heure est demandé (Anthropic) : son écriture coûte plus cher. */
  cacheLong: boolean
}
export const contexteNeuf = (): Contexte => ({ champsRetires: 0, images: 0, jetonsImages: 0, octetsImages: 0, cacheLong: false })

/** Rend la valeur à envoyer, ou refuse la demande. */
export type Regle = (valeur: unknown, contexte: Contexte) => unknown

export function refuser(raison: Raison): never {
  throw new RefusDemande(raison)
}

export function enregistrement(valeur: unknown): Objet {
  if (typeof valeur !== "object" || valeur === null || Array.isArray(valeur)) return refuser("champ")
  return valeur as Objet // objet simple : le corps vient de JSON.parse
}

const siVrai =
  (condition: (valeur: unknown) => boolean): Regle =>
  (valeur) =>
    condition(valeur) ? valeur : refuser("champ")

export const texte = siVrai((valeur) => typeof valeur === "string")
export const booleen = siVrai((valeur) => typeof valeur === "boolean")
export const nombre = siVrai((valeur) => typeof valeur === "number" && Number.isFinite(valeur))
export const entierPositif = siVrai((valeur) => Number.isSafeInteger(valeur) && Number(valeur) > 0)
export const parmi = (...permis: string[]) => siVrai((valeur) => typeof valeur === "string" && permis.includes(valeur))
/** Contenu sans effet chez le fournisseur : schéma d'un outil de fonction, arguments d'un appel. */
export const libre: Regle = (valeur) => valeur

export const ouNul =
  (regle: Regle): Regle =>
  (valeur, contexte) =>
    valeur === null ? null : regle(valeur, contexte)

export const texteOu =
  (regle: Regle): Regle =>
  (valeur, contexte) =>
    typeof valeur === "string" ? valeur : regle(valeur, contexte)

export const liste =
  (regle: Regle): Regle =>
  (valeur, contexte) =>
    Array.isArray(valeur) ? valeur.map((element) => regle(element, contexte)) : refuser("champ")

/** Ne garde que les champs connus. `interdits` : champs dont la présence refuse toute la demande. */
export function objet(
  champs: Record<string, Regle>,
  { requis = [], interdits = {} }: { requis?: string[]; interdits?: Record<string, Raison> } = {},
): Regle {
  return (valeur, contexte) => {
    const propre: Objet = {}
    for (const [cle, contenu] of Object.entries(enregistrement(valeur))) {
      const raison = Object.hasOwn(interdits, cle) ? interdits[cle] : undefined
      if (raison) refuser(raison)
      const regle = Object.hasOwn(champs, cle) ? champs[cle] : undefined
      if (regle) propre[cle] = regle(contenu, contexte)
      else contexte.champsRetires += 1
    }
    if (requis.some((cle) => !Object.hasOwn(propre, cle))) refuser("champ")
    return propre
  }
}

/** Choisit la règle par le champ `type`. Un type inconnu refuse : ce peut être un service payant ou une adresse. */
export function selonType(regles: Record<string, Regle>, raison: Raison, parDefaut?: string): Regle {
  return (valeur, contexte) => {
    const type = enregistrement(valeur).type ?? parDefaut
    const regle = typeof type === "string" && Object.hasOwn(regles, type) ? regles[type] : undefined
    return regle ? regle(valeur, contexte) : refuser(raison)
  }
}

export const TYPES_IMAGES = ["image/png", "image/jpeg", "image/webp", "image/gif"]
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const ADRESSE_DONNEES = /^data:([a-z]+\/[a-z]+);base64,/

function compterImage(donnees: string, contexte: Contexte): void {
  if (!BASE64.test(donnees)) refuser("piece")
  contexte.images += 1
  contexte.jetonsImages += majorerJetons(donnees)
  contexte.octetsImages += donnees.length
}

export const typeImage: Regle = (valeur) =>
  typeof valeur === "string" && TYPES_IMAGES.includes(valeur) ? valeur : refuser("piece")

/** Les octets d'une image, en base64. */
export const imageBase64: Regle = (valeur, contexte) => {
  if (typeof valeur !== "string") return refuser("piece")
  compterImage(valeur, contexte)
  return valeur
}

/** `data:image/…;base64,…` ; toute autre adresse est refusée. */
export const imageEnLigne: Regle = (valeur, contexte) => {
  const entete = typeof valeur === "string" ? ADRESSE_DONNEES.exec(valeur) : null
  if (typeof valeur !== "string" || !entete || !TYPES_IMAGES.includes(entete[1] ?? "")) return refuser("piece")
  compterImage(valeur.slice(entete[0].length), contexte)
  return valeur
}
