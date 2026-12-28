import type { Avoir, Client, Devis, Facture, Personne, RendezVous } from "./types.ts";

export type Piece = { reference: string; prix: number; physique: number; reserve: number; seuil: number };

/** Un devis et ce que l'atelier retient de sa réparation, hors de la forme publique. */
export type Dossier = { devis: Devis; termineLe: string | null; minutesReelles: number | null };

export type Atelier = {
  personnes: Map<string, Personne>;
  clients: Map<string, Client>;
  pieces: Map<string, Piece>;
  dossiers: Map<string, Dossier>;
  rendezVous: Map<string, RendezVous>;
  /** Dans l'ordre d'émission. */
  factures: Map<string, Facture>;
  avoirs: Map<string, Avoir>;
};

export function creerAtelier(): Atelier {
  return {
    personnes: new Map(),
    clients: new Map(),
    pieces: new Map(),
    dossiers: new Map(),
    rendezVous: new Map(),
    factures: new Map(),
    avoirs: new Map(),
  };
}
