// Squelette : la table et le calcul viennent avec le code.
import type { NomFournisseur, Usage } from "./types.ts"

export type Palier = {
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
export const TABLE: readonly Modele[] = []

export function coutReel(_modele: Modele, _usage: Usage): number {
  return Number.NaN
}
