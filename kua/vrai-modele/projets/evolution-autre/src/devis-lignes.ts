import { refus } from "./erreurs.ts";
import { pieceDe } from "./stock.ts";
import { estEntierMin } from "./valeurs.ts";
import type { Atelier, LignePiece } from "./types.ts";

/** Fusionne les lignes d'une même référence (quantités additionnées), dans l'ordre de première apparition. */
export function fusionnerLignes(atelier: Atelier, lignes: LignePiece[]): LignePiece[] {
  const quantites = new Map<string, number>();
  for (const ligne of lignes) {
    if (!estEntierMin(ligne.quantite, 1)) throw refus("VALEUR_INVALIDE");
    quantites.set(ligne.reference, (quantites.get(ligne.reference) ?? 0) + ligne.quantite);
  }
  for (const reference of quantites.keys()) pieceDe(atelier, reference);
  return [...quantites].map(([reference, quantite]) => ({ reference, quantite }));
}

/** Total des pièces au prix du jour ; les quantités `offertes` par référence ne sont pas facturées. */
export function montantPieces(atelier: Atelier, lignes: LignePiece[], offertes: Map<string, number>): number {
  let total = 0;
  for (const { reference, quantite } of lignes) {
    const offert = Math.min(quantite, offertes.get(reference) ?? 0);
    total += (quantite - offert) * pieceDe(atelier, reference).prix;
  }
  return total;
}
