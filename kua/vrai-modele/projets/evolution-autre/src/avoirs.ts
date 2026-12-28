import { refus } from "./erreurs.ts";
import { GERANT, exigerRole } from "./droits.ts";
import { prochainNumero } from "./numeros.ts";
import { jourDe } from "./temps.ts";
import type { Atelier, Avoir } from "./types.ts";

export const DELAI_AVOIR_JOURS = 60;

export function faireAvoir(atelier: Atelier, par: string, numero: string, date: string): Avoir {
  exigerRole(atelier, par, GERANT);
  const facture = atelier.factures.get(numero);
  if (!facture) throw refus("INTROUVABLE");
  if (facture.statut === "annulee") throw refus("STATUT_INVALIDE");
  const ecart = jourDe(date, "DATE_INVALIDE") - jourDe(facture.date, "DATE_INVALIDE");
  if (ecart < 0) throw refus("DATE_INVALIDE");
  if (ecart > DELAI_AVOIR_JOURS) throw refus("DELAI_DEPASSE");

  const avoir: Avoir = {
    numero: prochainNumero(atelier.compteurs.avoirs, "A", date),
    facture: facture.numero,
    date,
    ttc: -facture.ttc,
    rembourse: facture.paye,
  };
  facture.statut = "annulee";
  facture.reste = 0;
  atelier.avoirs.set(avoir.numero, avoir);
  return avoir;
}
