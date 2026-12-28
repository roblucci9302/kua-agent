import { refus } from "./erreurs.ts";
import { ACCUEIL_ET_GERANT, exigerRole } from "./droits.ts";
import { devisOuErreur } from "./devis.ts";
import { intervalleDe, dureeRendezVous, rendezVousConfirmes, verifierCreneau, verifierEtablis, verifierOuverture } from "./creneaux.ts";
import { instantDe, jourDe, versInstant, MINUTES_PAR_JOUR } from "./temps.ts";
import type { Atelier, RendezVous } from "./types.ts";

export const PENALITE_ANNULATION = 1500;
const DELAI_SANS_PENALITE = MINUTES_PAR_JOUR;

export interface DemandeRendezVous {
  devis: string;
  reparateur: string;
  debut: string;
}

export function prendreRendezVous(atelier: Atelier, par: string, demande: DemandeRendezVous): RendezVous {
  exigerRole(atelier, par, ACCUEIL_ET_GERANT);
  const devis = devisOuErreur(atelier, demande.devis);
  if (devis.statut !== "accepte") throw refus("STATUT_INVALIDE");
  if (atelier.personnes.get(demande.reparateur)?.role !== "reparateur") throw refus("PAS_REPARATEUR");
  const debut = instantDe(demande.debut, "HORAIRE_INVALIDE");
  if (debut % 15 !== 0) throw refus("HORAIRE_INVALIDE");
  const fin = debut + dureeRendezVous(devis.minutes);
  verifierOuverture(debut, fin);
  const dejaPlanifie = rendezVousConfirmes(atelier).some((rdv) => rdv.devis === devis.id);
  if (dejaPlanifie) throw refus("DEJA_PLANIFIE");
  verifierCreneau(atelier, demande.reparateur, debut, fin);
  verifierEtablis(atelier, debut, fin);

  atelier.compteurs.rdv += 1;
  const rdv: RendezVous = {
    id: `RDV-${atelier.compteurs.rdv}`,
    devis: devis.id,
    reparateur: demande.reparateur,
    debut: demande.debut,
    fin: versInstant(fin),
    statut: "confirme",
  };
  atelier.rendezVous.set(rdv.id, rdv);
  return rdv;
}

export function annulerRendezVous(atelier: Atelier, par: string, id: string, maintenant: string): RendezVous {
  const personne = exigerRole(atelier, par, ACCUEIL_ET_GERANT);
  const rdv = atelier.rendezVous.get(id);
  if (!rdv) throw refus("INTROUVABLE");
  if (rdv.statut !== "confirme") throw refus("STATUT_INVALIDE");
  const [debut] = intervalleDe(rdv);
  const instant = instantDe(maintenant, "DATE_INVALIDE");
  if (instant >= debut) throw refus("TROP_TARD");
  rdv.statut = "annule";
  if (personne.role !== "gerant" && debut - instant < DELAI_SANS_PENALITE) {
    const devis = devisOuErreur(atelier, rdv.devis);
    devis.penalites += PENALITE_ANNULATION;
  }
  return rdv;
}

export function rendezVousDe(atelier: Atelier, reparateur: string, jour: string): RendezVous[] {
  const numero = jourDe(jour, "DATE_INVALIDE");
  return rendezVousConfirmes(atelier)
    .filter((rdv) => rdv.reparateur === reparateur && jourDe(rdv.debut, "DATE_INVALIDE") === numero)
    .sort((a, b) => intervalleDe(a)[0] - intervalleDe(b)[0]);
}
