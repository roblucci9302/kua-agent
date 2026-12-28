import { dossierDe } from "./devis.ts";
import { refuser } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { jour } from "./temps.ts";

const JOURS_GARANTIE = 90;

type Demande = { client: string; appareil: string; date: string };

/** Vérifie la garantie et rend les quantités offertes, par référence. */
export function piecesOffertes(atelier: Atelier, numero: string, demande: Demande): Map<string, number> {
  const facture = atelier.factures.get(numero);
  if (facture === undefined || facture.statut !== "payee" || facture.client !== demande.client) {
    refuser("GARANTIE_REFUSEE");
  }
  const origine = dossierDe(atelier, facture.devis).devis;
  const age = jour(demande.date) - jour(facture.date);
  if (origine.appareil !== demande.appareil || age < 0 || age > JOURS_GARANTIE) refuser("GARANTIE_REFUSEE");
  return new Map(origine.pieces.map(({ reference, quantite }) => [reference, quantite]));
}
