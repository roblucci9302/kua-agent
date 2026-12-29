import { refus } from "./erreurs.ts";
import { ACCUEIL_ET_GERANT, exigerRole } from "./droits.ts";
import { devisOuErreur } from "./devis.ts";
import { JOURS_VALIDITE_GARANTIE } from "./garantie.ts";
import { pieceDe } from "./stock.ts";
import { jourDe } from "./temps.ts";
import type { Atelier, Devis } from "./types.ts";

export const JOURS_VALIDITE = 30;
export const SEUIL_GERANT_TTC = 30000;

/** Écart en jours entre la date de décision et celle du devis ; refus si la décision est antérieure. */
function ecartDepuisDevis(devis: Devis, date: string): number {
  const ecart = jourDe(date, "DATE_INVALIDE") - jourDe(devis.date, "DATE_INVALIDE");
  if (ecart < 0) throw refus("DATE_INVALIDE");
  return ecart;
}

export function accepterDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  const personne = exigerRole(atelier, par, ACCUEIL_ET_GERANT);
  const devis = devisOuErreur(atelier, id);
  if (devis.ttc > SEUIL_GERANT_TTC && personne.role !== "gerant") throw refus("INTERDIT");
  if (devis.statut !== "propose") throw refus("STATUT_INVALIDE");
  const ecart = ecartDepuisDevis(devis, date);
  const validite = devis.garantie === null ? JOURS_VALIDITE : JOURS_VALIDITE_GARANTIE;
  if (ecart > validite) throw refus("DEVIS_EXPIRE");
  for (const ligne of devis.pieces) {
    const piece = pieceDe(atelier, ligne.reference);
    if (piece.physique - piece.reserve < ligne.quantite) throw refus("STOCK_INSUFFISANT");
  }
  for (const ligne of devis.pieces) pieceDe(atelier, ligne.reference).reserve += ligne.quantite;
  devis.statut = "accepte";
  return devis;
}

export function refuserDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  exigerRole(atelier, par, ACCUEIL_ET_GERANT);
  const devis = devisOuErreur(atelier, id);
  if (devis.statut !== "propose") throw refus("STATUT_INVALIDE");
  ecartDepuisDevis(devis, date);
  devis.statut = "refuse";
  return devis;
}
