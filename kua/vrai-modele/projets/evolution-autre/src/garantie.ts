import { refus } from "./erreurs.ts";
import { jourDe } from "./temps.ts";
import type { Atelier } from "./types.ts";

export const JOURS_GARANTIE = 90;
export const JOURS_VALIDITE_GARANTIE = 7;

/**
 * Quantités par référence que la facture d'origine permet d'offrir, si la garantie est valable.
 * Refus `GARANTIE_REFUSEE` sinon.
 */
export function quantitesGarantie(
  atelier: Atelier,
  client: string,
  appareil: string,
  date: string,
  numero: string,
): Map<string, number> {
  const facture = atelier.factures.get(numero);
  if (!facture || facture.statut !== "payee" || facture.client !== client) throw refus("GARANTIE_REFUSEE");
  const origine = atelier.devis.get(facture.devis);
  if (!origine || origine.appareil !== appareil) throw refus("GARANTIE_REFUSEE");
  const ecart = jourDe(date, "DATE_INVALIDE") - jourDe(facture.date, "DATE_INVALIDE");
  if (ecart < 0 || ecart > JOURS_GARANTIE) throw refus("GARANTIE_REFUSEE");
  return new Map(origine.pieces.map((ligne) => [ligne.reference, ligne.quantite]));
}
