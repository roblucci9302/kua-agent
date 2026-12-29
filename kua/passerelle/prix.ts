// Modèles permis, prix, et calcul de la dépense en nanodollars (entiers : réserver puis rendre tombe juste).
import table from "./modeles.json" with { type: "json" }
import type { NomFournisseur, Plafonds, Usage } from "./types.ts"

/** Dollars par million de jetons. Le palier vaut pour toute la demande, selon son entrée entière. */
export type Palier = {
  /** Dernier nombre de jetons d'entrée du palier, cache compris ; `null` : sans limite. */
  jusqua: number | null
  entree: number
  cacheLecture: number
  cacheEcriture: number
  cacheEcritureLongue: number
  sortie: number
}
export type Modele = {
  fournisseur: NomFournisseur
  id: string
  /** Affiché à l'utilisateur. */
  nom: string
  role: "fort" | "economique"
  /** Fenêtre du fabricant, et son entrée la plus longue quand il en fixe une ; la liste en annonce une plus courte. */
  contexte: number
  entreeMax?: number
  sortieMax: number
  /** Annonces, reprises dans la liste : la passerelle ne refuse rien de plus à cause d'elles ; elle peut retirer un réglage. */
  outils: boolean
  images: boolean
  pdf: boolean
  temperature: boolean
  poidsOuverts: boolean
  /** Champ où le modèle rend sa réflexion, s'il a le sien. */
  champReflexion?: string
  /** Absent : il ne réfléchit pas. Les niveaux portent les noms du fabricant ; `interrupteur` : elle se coupe. */
  reflexion?: { niveaux: string[]; interrupteur: boolean }
  /** `false` : le fabricant refuse une demande qui impose un outil ; elle part avec un choix libre. */
  outilImpose?: boolean
  /** Le plus de jetons qu'une image puisse coûter : c'est ce qui est réservé pour chacune. */
  jetonsParImage: number
  /** Comment on sait que la sortie demandée borne toute la sortie facturée, réflexion comprise. Absent : pas servi. */
  sortieBornee?: string
  paliers: Palier[]
}

export const NANODOLLARS = 1_000_000_000
/** Un jeton à 1 $ le million coûte 1 000 nanodollars. */
const NANODOLLARS_PAR_JETON = NANODOLLARS / 1_000_000

// Le JSON n'a que des chaînes là où le type attend des noms précis ; un essai vérifie la table.
export const TABLE = table.modeles as readonly Modele[]

const PRIX = ["entree", "cacheLecture", "cacheEcriture", "cacheEcritureLongue", "sortie"] as const

/** Un prix oublié rendrait la dépense incalculable, donc le plafond sans effet : ce modèle n'est ni servi ni annoncé. */
export const aPrixComplet = ({ paliers }: Modele): boolean =>
  paliers.at(-1)?.jusqua === null && paliers.every((palier) => PRIX.every((prix) => palier[prix] > 0))

/** Fermé tant que rien ne dit le contraire : un oubli dans la table ne peut pas ouvrir un modèle. */
export const estOuvert = ({ sortieBornee }: Modele): boolean => Boolean(sortieBornee)

export function trouverModele(
  modeles: readonly Modele[],
  fournisseur: NomFournisseur,
  id: string,
): Modele | undefined {
  return modeles.find((modele) => modele.fournisseur === fournisseur && modele.id === id && aPrixComplet(modele))
}

/** Dernière entrée avant que le prix monte ; rien si elle n'y arrive jamais, ou si le prix ne monte pas. */
export function entreeAvantHausse({ paliers }: Modele, entreeMax: number): number | undefined {
  const rang = paliers.findIndex((palier, i) => {
    const suivant = paliers[i + 1]
    return suivant !== undefined && PRIX.some((prix) => suivant[prix] > palier[prix])
  })
  const jusqua = paliers[rang]?.jusqua
  return typeof jusqua === "number" && jusqua < entreeMax ? jusqua : undefined
}

function palierPour(modele: Modele, entree: number): Palier {
  const palier = modele.paliers.find(({ jusqua }) => jusqua === null || entree <= jusqua)
  if (!palier) throw new Error("modèle sans prix")
  return palier
}

export function coutReel(modele: Modele, usage: Usage): number {
  const entree = usage.entree + usage.cacheLecture + usage.cacheEcriture + usage.cacheEcritureLongue
  const palier = palierPour(modele, entree)
  const total =
    usage.entree * palier.entree +
    usage.cacheLecture * palier.cacheLecture +
    usage.cacheEcriture * palier.cacheEcriture +
    usage.cacheEcritureLongue * palier.cacheEcritureLongue +
    usage.sortie * palier.sortie
  return Math.round(total * NANODOLLARS_PAR_JETON)
}

/** Ce que la sortie permise coûte à elle seule, une fois l'entrée raccourcie au plus : le premier palier. */
export function coutSortieSeule(modele: Modele, sortie: number): number {
  return coutMajore(modele, { entree: 0, sortie, cacheLong: false })
}

/** `entree` : les jetons d'entrée qu'on ne peut pas dépasser. Ils font le montant et le palier. */
export type DemandeMajoree = { entree: number; sortie: number; cacheLong: boolean }

/** Toute l'entrée au prix d'écriture du cache, toute la sortie permise. Aucun prix ne baisse d'un palier à l'autre. */
export function coutMajore(modele: Modele, { entree, sortie, cacheLong }: DemandeMajoree): number {
  const palier = palierPour(modele, entree)
  const prixEntree = Math.max(palier.entree, palier.cacheEcriture, cacheLong ? palier.cacheEcritureLongue : 0)
  return Math.ceil((entree * prixEntree + sortie * palier.sortie) * NANODOLLARS_PAR_JETON)
}

/** Ce qu'une sortie pleine coûte au plus pour être servie à tout le monde, petits comptes compris. */
const SORTIE_PLEINE_MAX = 0.25 * NANODOLLARS
/** Au-delà, le plafond doit en payer quatre : une seule réponse ne peut pas l'emporter, et il reste de quoi envoyer du texte. */
const SORTIES_PLEINES_PAR_PLAFOND = 4

/** Le plafond, en nanodollars, sous lequel ce modèle n'est ni servi ni annoncé. */
export function plafondNecessaire({ sortieMax, paliers }: Modele): number {
  const pleine = sortieMax * Math.max(...paliers.map((palier) => palier.sortie)) * NANODOLLARS_PAR_JETON
  return pleine <= SORTIE_PLEINE_MAX ? 0 : pleine * SORTIES_PLEINES_PAR_PLAFOND
}

export const estAbordable = (modele: Modele, { compte, global }: Plafonds): boolean =>
  Math.min(compte, global) >= plafondNecessaire(modele)

/** La plus longue entrée, `max` au plus, que ce montant paie avec cette sortie. Le coût ne baisse jamais quand elle grandit. */
export function entreePayable(modele: Modele, sortie: number, montant: number, max: number): number {
  let payable = 0
  let refusee = max + 1
  while (refusee - payable > 1) {
    const milieu = Math.floor((payable + refusee) / 2)
    if (coutMajore(modele, { entree: milieu, sortie, cacheLong: false }) <= montant) payable = milieu
    else refusee = milieu
  }
  return payable
}
