// Petites règles qui reconstruisent un corps de demande : ce qui n'est pas permis n'est pas recopié.
import { allongementNfc } from "../octets.ts"
import { estObjet } from "../types.ts"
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
  /** Leur nombre : chacune vaut le forfait du modèle, qui n'est pas encore connu ici. */
  images: number
  /** Leur base64, qui ne compte pas comme du texte. */
  octetsImages: number
  /** Jetons que le fournisseur peut compter en plus d'un par octet de texte. */
  jetonsAjoutes: number
  /** Un cache d'une heure est demandé (Anthropic) : son écriture coûte plus cher. */
  cacheLong: boolean
  /** Un outil est proposé, choisi, ou déjà appelé dans la conversation. */
  outils: boolean
  /** Une réflexion chiffrée revient : elle est facturée à sa longueur d'origine, pas à celle de son texte. */
  reflexionChiffree: boolean
  /** Un schéma de réponse est imposé : le fabricant peut le recopier, donc facturer plus que son texte. */
  schemaImpose: boolean
}
export const contexteNeuf = (): Contexte => ({
  champsRetires: 0,
  images: 0,
  octetsImages: 0,
  jetonsAjoutes: 0,
  cacheLong: false,
  outils: false,
  reflexionChiffree: false,
  schemaImpose: false,
})

/**
 * Balises posées autour d'un message, d'une pièce, d'un outil ou d'un paramètre d'appel. La forme la plus longue
 * connue, `<｜DSML｜parameter name="…" string="false">…</｜DSML｜parameter>` de DeepSeek, en prend 15.
 */
const JETONS_PAR_ELEMENT = 16
/** Espaces et séparateurs ajoutés autour d'un champ quand le fournisseur réécrit un schéma ou des arguments. */
const JETONS_PAR_CHAMP = 4
/** Un nombre relu puis réécrit change de forme : `1e15` devient `1000000000000000.0`. Le plus long : `-1.2345678901234567e-300`. */
const JETONS_PAR_NOMBRE = 24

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

/** Ce que la réécriture d'une valeur peut ajouter à ses octets. */
function compterReecriture(valeur: unknown): number {
  if (typeof valeur === "number") return JETONS_PAR_NOMBRE
  if (typeof valeur !== "object" || valeur === null) return 0
  return Object.values(valeur).reduce((total: number, contenu) => total + JETONS_PAR_CHAMP + compterReecriture(contenu), 0)
}

/** Contenu sans effet chez le fournisseur : le schéma d'un outil de fonction, son résultat. */
export const libre: Regle = (valeur, contexte) => {
  contexte.jetonsAjoutes += compterReecriture(valeur)
  return valeur
}

/** Les arguments d'un appel : chacun est réécrit entre ses propres balises. */
export const parametres: Regle = (valeur, contexte) => {
  if (estObjet(valeur)) contexte.jetonsAjoutes += Object.keys(valeur).length * JETONS_PAR_ELEMENT
  return libre(valeur, contexte)
}

/** Les mêmes, écrits en JSON dans un texte. */
export const parametresEcrits: Regle = (valeur, contexte) => {
  if (typeof valeur !== "string") return refuser("champ")
  const lus = lireJson(valeur)
  if (lus === undefined) return valeur
  parametres(lus, contexte)
  // Ces textes-là sont échappés une fois de plus : le parcours de la demande entière ne les voit pas décodés.
  contexte.jetonsAjoutes += allongementNfc(lus)
  return valeur
}

function lireJson(ecrit: string): unknown {
  try {
    return JSON.parse(ecrit)
  } catch {
    return undefined // appel mal écrit par le modèle : le fournisseur n'a rien à réécrire
  }
}

/** Note au passage ce que la demande porte ; la règle décide seule de ce qui part. */
export const enNotant =
  (quoi: "outils" | "reflexionChiffree" | "schemaImpose", regle: Regle): Regle =>
  (valeur, contexte) => {
    contexte[quoi] = true
    return regle(valeur, contexte)
  }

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
  (valeur, contexte) => {
    if (!Array.isArray(valeur)) return refuser("champ")
    contexte.jetonsAjoutes += valeur.length * JETONS_PAR_ELEMENT
    return valeur.map((element) => regle(element, contexte))
  }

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
