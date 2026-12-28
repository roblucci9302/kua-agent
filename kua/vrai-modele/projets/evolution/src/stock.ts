import type { Atelier, Ligne, Piece } from "./modele.ts"
import { exigerEntier, refuser } from "./outils.ts"
import { exigerGerant } from "./personnes.ts"

export const pieceConnue = (atelier: Atelier, reference: string) => atelier.pieces.get(reference) ?? refuser("PIECE_INCONNUE")
const disponible = ({ physique, reserve }: Piece) => physique - reserve

export function ajouterPiece(
  atelier: Atelier,
  par: string,
  { reference, prix, quantite, seuil }: { reference: string; prix: number; quantite: number; seuil: number },
) {
  exigerGerant(atelier, par)
  if (atelier.pieces.has(reference)) refuser("DEJA_EXISTANT")
  exigerEntier(prix, 1)
  exigerEntier(quantite, 0)
  exigerEntier(seuil, 0)
  atelier.pieces.set(reference, { prix, physique: quantite, reserve: 0, seuil })
}

export function changerPrix(atelier: Atelier, par: string, reference: string, prix: number) {
  exigerGerant(atelier, par)
  const piece = pieceConnue(atelier, reference)
  exigerEntier(prix, 1)
  piece.prix = prix
}

export function recevoir(atelier: Atelier, par: string, reference: string, quantite: number) {
  exigerGerant(atelier, par)
  const piece = pieceConnue(atelier, reference)
  exigerEntier(quantite, 1)
  piece.physique += quantite
}

export function stockDe(atelier: Atelier, reference: string) {
  const piece = pieceConnue(atelier, reference)
  return { physique: piece.physique, reserve: piece.reserve, disponible: disponible(piece) }
}

export const aCommander = (atelier: Atelier) =>
  [...atelier.pieces].filter(([, piece]) => disponible(piece) <= piece.seuil).map(([reference]) => reference).sort()

/** Tout ou rien : une seule pièce manquante, et rien n'est réservé. */
export function reserver(atelier: Atelier, lignes: Ligne[]) {
  if (lignes.some((l) => disponible(pieceConnue(atelier, l.reference)) < l.quantite)) refuser("STOCK_INSUFFISANT")
  for (const { reference, quantite } of lignes) pieceConnue(atelier, reference).reserve += quantite
}

export function sortirDuStock(atelier: Atelier, lignes: Ligne[]) {
  for (const { reference, quantite } of lignes) {
    const piece = pieceConnue(atelier, reference)
    piece.physique -= quantite
    piece.reserve -= quantite
  }
}
