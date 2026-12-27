import { euros } from "./montants.ts"
import { soldeDe } from "./solde.ts"
import type { Adherent, Paiement } from "./types.ts"

export type Ligne = { id: string; nom: string; reste: number }

export function recapDuMois(adherents: readonly Adherent[], paiements: readonly Paiement[], mois: string): Ligne[] {
  return adherents.map((adherent) => ({ id: adherent.id, nom: adherent.nom, reste: soldeDe(adherent, paiements, mois) }))
}

export function texteDuRecap(lignes: readonly Ligne[]): string {
  return lignes.map(({ nom, reste }) => (reste === 0 ? `${nom} : à jour` : `${nom} : doit ${euros(reste)}`)).join("\n")
}
