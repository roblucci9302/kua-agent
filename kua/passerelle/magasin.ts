// Squelette : interface seule, rien n'est compté.
import type { NomFournisseur, Plafonds, Usage } from "./types.ts"

export type Compte = { id: string; revoque: boolean }
export type DemandeReservation = {
  compte: string
  /** Jour UTC, AAAA-MM-JJ. */
  jour: string
  fournisseur: NomFournisseur
  modele: string
  montant: number
  plafonds: Plafonds
}
export type Reservation = { accordee: true; id: string } | { accordee: false; plafond: "compte" | "global" }
export type Reglement = { usage: Usage; cout: number; interrompue: boolean }
export type Ligne = {
  compte: string
  mois: string
  jour: string
  fournisseur: NomFournisseur
  modele: string
  demandes: number
  interrompues: number
  usage: Usage
  cout: number
}

export interface Magasin {
  /** `empreinte` : SHA-256 du jeton, en hexadécimal. */
  compteDuJeton(empreinte: string): Promise<Compte | undefined>
  /** Une seule opération atomique : vérifie les deux plafonds et engage le montant. */
  reserver(demande: DemandeReservation): Promise<Reservation>
  /** Remplace le montant réservé par le coût, au jour de la réservation. Sans effet la seconde fois. */
  regler(id: string, reglement: Reglement): Promise<void>
  /** Rend tout le montant réservé. */
  rendre(id: string): Promise<void>
  /** Dépense du jour, réservations en cours comprises, en nanodollars. */
  depense(jour: string, compte?: string): Promise<number>
  releve(): Promise<Ligne[]>
}

export function creerMagasinMemoire(_jetons: Iterable<[empreinte: string, compte: Compte]>): Magasin {
  return {
    compteDuJeton: async () => undefined,
    reserver: async () => ({ accordee: false, plafond: "global" }),
    regler: async () => {},
    rendre: async () => {},
    depense: async () => Number.NaN,
    releve: async () => [],
  }
}
