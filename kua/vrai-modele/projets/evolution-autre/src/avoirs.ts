import { exigerRole, GERANT } from "./droits.ts";
import { refuser } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { factureInterne } from "./factures.ts";
import { numeroSuivant } from "./numerotation.ts";
import { jour } from "./temps.ts";
import type { Avoir } from "./types.ts";

const DELAI_JOURS = 60;

export function faireAvoir(atelier: Atelier, par: string, numero: string, date: string): Avoir {
  exigerRole(atelier, par, GERANT);
  const facture = factureInterne(atelier, numero);
  if (facture.statut === "annulee") refuser("STATUT_INVALIDE");
  const age = jour(date) - jour(facture.date);
  if (age < 0) refuser("DATE_INVALIDE");
  if (age > DELAI_JOURS) refuser("DELAI_DEPASSE");
  const avoir: Avoir = {
    numero: numeroSuivant("A", date, atelier.avoirs.keys()),
    facture: numero,
    date,
    ttc: 0 - facture.ttc,
    rembourse: facture.paye,
  };
  atelier.avoirs.set(avoir.numero, avoir);
  facture.statut = "annulee";
  facture.reste = 0;
  return { ...avoir };
}
