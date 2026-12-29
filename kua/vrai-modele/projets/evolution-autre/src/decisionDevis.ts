import { copieDevis, dossierDe } from "./devis.ts";
import { exigerRole, GUICHET } from "./droits.ts";
import { refuser } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { reserver } from "./stock.ts";
import { jour } from "./temps.ts";
import type { Devis } from "./types.ts";

const PLAFOND_ACCUEIL = 30_000;
const VALIDITE_JOURS = 30;
const VALIDITE_GARANTIE_JOURS = 7;

/** Jours écoulés depuis le devis, s'il peut encore être accepté ou refusé à cette date. */
function ageADecider(devis: Devis, date: string): number {
  if (devis.statut !== "propose") refuser("STATUT_INVALIDE");
  const age = jour(date) - jour(devis.date);
  if (age < 0) refuser("DATE_INVALIDE");
  return age;
}

export function accepterDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  const personne = exigerRole(atelier, par, GUICHET);
  const { devis } = dossierDe(atelier, id);
  // Un droit : il se vérifie avant le statut et les dates.
  if (devis.ttc > PLAFOND_ACCUEIL && personne.role !== "gerant") refuser("INTERDIT");
  const validite = devis.garantie === null ? VALIDITE_JOURS : VALIDITE_GARANTIE_JOURS;
  if (ageADecider(devis, date) > validite) refuser("DEVIS_EXPIRE");
  reserver(atelier, devis.pieces);
  devis.statut = "accepte";
  return copieDevis(devis);
}

export function refuserDevis(atelier: Atelier, par: string, id: string, date: string): Devis {
  exigerRole(atelier, par, GUICHET);
  const { devis } = dossierDe(atelier, id);
  ageADecider(devis, date);
  devis.statut = "refuse";
  return copieDevis(devis);
}
