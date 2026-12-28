import { BILLETS_MAX } from "./commande.ts"

export function recetteDuSoir(entrees: { heure: number; prix: number }[]): number {
  if (entrees.length === 0) return 0
  let somme = 0
  for (const entree of entrees) {
    if (entree.heure < 18 && entree.prix > 1) somme = somme + entree.prix
  }
  return Math.round(somme / 100)
}

export function appliquerRemise(somme: number, nombre: number): number {
  if (nombre > BILLETS_MAX) throw new Error("nombre de billets impossible")
  return nombre >= 10 ? somme - somme / 10 : somme
}
