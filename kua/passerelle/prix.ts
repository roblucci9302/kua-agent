// Modèles permis, prix, et calcul de la dépense en nanodollars (entiers : réserver puis rendre tombe juste).
import table from "./prix.json" with { type: "json" }
import type { NomFournisseur, Usage } from "./types.ts"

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
  role: "fort" | "economique"
  sortieMax: number
  paliers: Palier[]
}

export const NANODOLLARS = 1_000_000_000
/** Un jeton à 1 $ le million coûte 1 000 nanodollars. */
const NANODOLLARS_PAR_JETON = NANODOLLARS / 1_000_000

// Le JSON n'a que des chaînes là où le type attend des noms précis ; un essai vérifie la table.
export const TABLE = table.modeles as readonly Modele[]

export function trouverModele(
  modeles: readonly Modele[],
  fournisseur: NomFournisseur,
  id: string,
): Modele | undefined {
  return modeles.find(
    (modele) => modele.fournisseur === fournisseur && modele.id === id && modele.paliers.at(-1)?.jusqua === null,
  )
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
  return coutMajore(modele, { entree: 0, entreeMax: 0, sortie, cacheLong: false })
}

export type DemandeMajoree = {
  /** Jetons d'entrée estimés : ils font le montant. */
  entree: number
  /** Jetons d'entrée qu'on ne peut pas dépasser : ils font le palier, car un palier multiplie tout le prix. */
  entreeMax: number
  sortie: number
  cacheLong: boolean
}

/** Toute l'entrée au prix d'écriture du cache, toute la sortie permise, au palier le plus cher atteignable. */
export function coutMajore(modele: Modele, { entree, entreeMax, sortie, cacheLong }: DemandeMajoree): number {
  const atteignables = modele.paliers.filter((_, rang) => entreeMax > (modele.paliers[rang - 1]?.jusqua ?? -1))
  const couts = atteignables.map((palier) => {
    const prixEntree = Math.max(palier.entree, palier.cacheEcriture, cacheLong ? palier.cacheEcritureLongue : 0)
    return entree * prixEntree + sortie * palier.sortie
  })
  return Math.ceil(Math.max(...couts) * NANODOLLARS_PAR_JETON)
}
