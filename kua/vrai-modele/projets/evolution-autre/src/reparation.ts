import { copieDevis, dossierDe } from "./devis.ts";
import { ATELIER, exigerRole } from "./droits.ts";
import { refuser } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { rendezVousConfirme } from "./rendezVous.ts";
import { sortirReservees } from "./stock.ts";
import { jour, jourDe } from "./temps.ts";
import type { Devis } from "./types.ts";
import { exigerEntier } from "./valeurs.ts";

type Constat = { date: string; minutes: number };

export function terminerReparation(atelier: Atelier, par: string, id: string, { date, minutes }: Constat): Devis {
  const personne = exigerRole(atelier, par, ATELIER);
  const dossier = dossierDe(atelier, id);
  const rdv = rendezVousConfirme(atelier, id);
  if (rdv === undefined) refuser("PAS_PLANIFIE");
  if (personne.role !== "gerant" && rdv.reparateur !== personne.id) refuser("INTERDIT");
  if (jour(date) < jour(jourDe(rdv.debut))) refuser("DATE_INVALIDE");
  exigerEntier(minutes, 0);
  sortirReservees(atelier, dossier.devis.pieces);
  rdv.statut = "termine";
  dossier.devis.statut = "termine";
  dossier.termineLe = date;
  dossier.minutesReelles = minutes;
  return copieDevis(dossier.devis);
}
