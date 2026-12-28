import { prixBillet } from "./tarifs.ts"
import type { Seance, Spectateur } from "./tarifs.ts"

const GROUPE_DES = 10
const BILLETS_MAX = 20
const REMISE_GROUPE_POUR_CENT = 10

export function total(spectateurs: readonly Spectateur[], seance: Seance): number {
  if (spectateurs.length === 0 || spectateurs.length > BILLETS_MAX) throw new Error("nombre de billets impossible")
  let somme = 0
  for (const spectateur of spectateurs) somme += prixBillet(spectateur, seance)
  const remise = spectateurs.length >= GROUPE_DES ? (somme * REMISE_GROUPE_POUR_CENT) / 100 : 0
  return somme - remise
}
