import type { Atelier, Compteurs } from "./types.ts";

export function creerAtelier(): Atelier {
  const compteurs: Compteurs = { devis: 0, rdv: 0, factures: new Map(), avoirs: new Map() };
  return {
    personnes: new Map(),
    clients: new Map(),
    pieces: new Map(),
    devis: new Map(),
    rendezVous: new Map(),
    factures: new Map(),
    avoirs: new Map(),
    reparations: new Map(),
    compteurs,
    derniereFacture: null,
  };
}
