import { exigerRole, GERANT } from "./droits.ts";
import { refuser, trouver } from "./erreurs.ts";
import type { Atelier, Piece } from "./etat.ts";
import type { LignePiece } from "./types.ts";
import { exigerEntier } from "./valeurs.ts";

type NouvellePiece = { reference: string; prix: number; quantite: number; seuil: number };

export function pieceDe(atelier: Atelier, reference: string): Piece {
  return trouver(atelier.pieces, reference, "PIECE_INCONNUE");
}

const disponible = (piece: Piece): number => piece.physique - piece.reserve;

export function ajouterPiece(atelier: Atelier, par: string, nouvelle: NouvellePiece): void {
  exigerRole(atelier, par, GERANT);
  const { reference, prix, quantite, seuil } = nouvelle;
  if (atelier.pieces.has(reference)) refuser("DEJA_EXISTANT");
  exigerEntier(prix, 1);
  exigerEntier(quantite, 0);
  exigerEntier(seuil, 0);
  atelier.pieces.set(reference, { reference, prix, physique: quantite, reserve: 0, seuil });
}

export function changerPrix(atelier: Atelier, par: string, reference: string, prix: number): void {
  exigerRole(atelier, par, GERANT);
  const piece = pieceDe(atelier, reference);
  exigerEntier(prix, 1);
  piece.prix = prix;
}

export function recevoir(atelier: Atelier, par: string, reference: string, quantite: number): void {
  exigerRole(atelier, par, GERANT);
  const piece = pieceDe(atelier, reference);
  exigerEntier(quantite, 1);
  piece.physique += quantite;
}

export function stockDe(atelier: Atelier, reference: string): { physique: number; reserve: number; disponible: number } {
  const piece = pieceDe(atelier, reference);
  return { physique: piece.physique, reserve: piece.reserve, disponible: disponible(piece) };
}

export function aCommander(atelier: Atelier): string[] {
  return [...atelier.pieces.values()]
    .filter((piece) => disponible(piece) <= piece.seuil)
    .map((piece) => piece.reference)
    .sort();
}

/** Réserve toutes les lignes, ou aucune. */
export function reserver(atelier: Atelier, lignes: readonly LignePiece[]): void {
  const manque = lignes.some(({ reference, quantite }) => disponible(pieceDe(atelier, reference)) < quantite);
  if (manque) refuser("STOCK_INSUFFISANT");
  for (const { reference, quantite } of lignes) pieceDe(atelier, reference).reserve += quantite;
}

export function sortirReservees(atelier: Atelier, lignes: readonly LignePiece[]): void {
  for (const { reference, quantite } of lignes) {
    const piece = pieceDe(atelier, reference);
    piece.physique -= quantite;
    piece.reserve -= quantite;
  }
}
