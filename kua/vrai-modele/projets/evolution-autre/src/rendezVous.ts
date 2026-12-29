import { dossierDe } from "./devis.ts";
import { exigerRole, GUICHET } from "./droits.ts";
import { refuser, trouver } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import { estOuvert } from "./horaires.ts";
import { MINUTES_PAR_TRANCHE, tranches } from "./mainOeuvre.ts";
import { exigerCreneauLibre } from "./occupation.ts";
import { ecrireInstant, instant, jourDe, MINUTES_PAR_JOUR } from "./temps.ts";
import type { RendezVous } from "./types.ts";

const DUREE_SANS_MAIN_OEUVRE = 30;
const PENALITE_ANNULATION = 1500;
const PREAVIS = MINUTES_PAR_JOUR;

type DemandeRendezVous = { devis: string; reparateur: string; debut: string };

const confirmes = (atelier: Atelier): RendezVous[] =>
  [...atelier.rendezVous.values()].filter((rdv) => rdv.statut === "confirme");

export function rendezVousConfirme(atelier: Atelier, devis: string): RendezVous | undefined {
  return confirmes(atelier).find((rdv) => rdv.devis === devis);
}

export function prendreRendezVous(atelier: Atelier, par: string, demande: DemandeRendezVous): RendezVous {
  exigerRole(atelier, par, GUICHET);
  const { devis, reparateur, debut } = demande;
  const dossier = dossierDe(atelier, devis);
  if (dossier.devis.statut !== "accepte") refuser("STATUT_INVALIDE");
  if (atelier.personnes.get(reparateur)?.role !== "reparateur") refuser("PAS_REPARATEUR");
  const depart = instant(debut, "HORAIRE_INVALIDE");
  if (depart % MINUTES_PAR_TRANCHE !== 0) refuser("HORAIRE_INVALIDE");
  const { minutes } = dossier.devis;
  const duree = minutes === 0 ? DUREE_SANS_MAIN_OEUVRE : tranches(minutes) * MINUTES_PAR_TRANCHE;
  const fin = depart + duree;
  if (!estOuvert(depart, fin)) refuser("FERME");
  if (rendezVousConfirme(atelier, devis) !== undefined) refuser("DEJA_PLANIFIE");
  exigerCreneauLibre(confirmes(atelier), reparateur, { debut: depart, fin });
  const rdv: RendezVous = {
    id: `R-${atelier.rendezVous.size + 1}`,
    devis,
    reparateur,
    debut,
    fin: ecrireInstant(fin),
    statut: "confirme",
  };
  atelier.rendezVous.set(rdv.id, rdv);
  return { ...rdv };
}

export function annulerRendezVous(atelier: Atelier, par: string, id: string, maintenant: string): RendezVous {
  const personne = exigerRole(atelier, par, GUICHET);
  const rdv = trouver(atelier.rendezVous, id, "INTROUVABLE");
  if (rdv.statut !== "confirme") refuser("STATUT_INVALIDE");
  const preavis = instant(rdv.debut, "HORAIRE_INVALIDE") - instant(maintenant, "DATE_INVALIDE");
  if (preavis <= 0) refuser("TROP_TARD");
  if (preavis < PREAVIS && personne.role !== "gerant") {
    dossierDe(atelier, rdv.devis).devis.penalites += PENALITE_ANNULATION;
  }
  rdv.statut = "annule";
  return { ...rdv };
}

export function rendezVousDe(atelier: Atelier, reparateur: string, jour: string): RendezVous[] {
  return confirmes(atelier)
    .filter((rdv) => rdv.reparateur === reparateur && jourDe(rdv.debut) === jour)
    .sort((a, b) => (a.debut < b.debut ? -1 : 1))
    .map((rdv) => ({ ...rdv }));
}
