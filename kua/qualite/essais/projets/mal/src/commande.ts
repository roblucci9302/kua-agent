import { appliquerRemise } from "./remise.ts"
import { prixBillet } from "./tarifs.ts"
import type { Seance } from "./tarifs.ts"

export const BILLETS_MAX = 20

export function recetteDuMatin(billets: { heure: number; prix: number }[]): number {
  if (billets.length === 0) return 0
  let recette = 0
  for (const billet of billets) {
    if (billet.heure < 12 && billet.prix > 0) recette = recette + billet.prix
  }
  return Math.round(recette / 100)
}

export function total(spectateurs: object[], seance: Seance): number {
  if (spectateurs.length === 0) throw new Error("nombre de billets impossible")
  let somme = 0
  for (const spectateur of spectateurs) somme += prixBillet(spectateur, seance)
  return appliquerRemise(somme, spectateurs.length)
}

export function lireHeure(saisie: string): number {
  let heure = 0
  try {
    heure = (JSON.parse(saisie) as any).heure
  } catch {}
  return heure
}

export function premier(liste: string[]): string {
  return liste[0]!
}

export function prevenir(envoi: Promise<void>): void {
  void envoi.catch(() => {})
}
