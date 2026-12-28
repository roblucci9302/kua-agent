import { refus } from "./erreurs.ts";
import { GERANT, exigerRole } from "./droits.ts";
import { estEntierMin } from "./valeurs.ts";
import type { Atelier, PieceStock } from "./types.ts";

export interface NouvellePiece {
  reference: string;
  prix: number;
  quantite: number;
  seuil: number;
}

export function pieceDe(atelier: Atelier, reference: string): PieceStock {
  const piece = atelier.pieces.get(reference);
  if (!piece) throw refus("PIECE_INCONNUE");
  return piece;
}

export function ajouterPiece(atelier: Atelier, par: string, piece: NouvellePiece): void {
  exigerRole(atelier, par, GERANT);
  if (atelier.pieces.has(piece.reference)) throw refus("DEJA_EXISTANT");
  if (!estEntierMin(piece.prix, 1) || !estEntierMin(piece.quantite, 0) || !estEntierMin(piece.seuil, 0)) {
    throw refus("VALEUR_INVALIDE");
  }
  atelier.pieces.set(piece.reference, {
    reference: piece.reference,
    prix: piece.prix,
    physique: piece.quantite,
    reserve: 0,
    seuil: piece.seuil,
  });
}

export function changerPrix(atelier: Atelier, par: string, reference: string, prix: number): void {
  exigerRole(atelier, par, GERANT);
  const piece = pieceDe(atelier, reference);
  if (!estEntierMin(prix, 1)) throw refus("VALEUR_INVALIDE");
  piece.prix = prix;
}

export function recevoir(atelier: Atelier, par: string, reference: string, quantite: number): void {
  exigerRole(atelier, par, GERANT);
  const piece = pieceDe(atelier, reference);
  if (!estEntierMin(quantite, 1)) throw refus("VALEUR_INVALIDE");
  piece.physique += quantite;
}

export function stockDe(atelier: Atelier, reference: string): { physique: number; reserve: number; disponible: number } {
  const piece = pieceDe(atelier, reference);
  return { physique: piece.physique, reserve: piece.reserve, disponible: piece.physique - piece.reserve };
}

export function aCommander(atelier: Atelier): string[] {
  const refs = [...atelier.pieces.values()]
    .filter((piece) => piece.physique - piece.reserve <= piece.seuil)
    .map((piece) => piece.reference);
  return refs.sort();
}
