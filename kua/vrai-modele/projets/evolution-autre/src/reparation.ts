import { refus } from "./erreurs.ts";
import { personneDe } from "./droits.ts";
import { devisOuErreur } from "./devis.ts";
import { rendezVousConfirmes } from "./creneaux.ts";
import { pieceDe } from "./stock.ts";
import { jourDe } from "./temps.ts";
import { estEntierMin } from "./valeurs.ts";
import type { Atelier, Devis, RendezVous } from "./types.ts";

function rendezVousDuDevis(atelier: Atelier, devis: string): RendezVous | undefined {
  return rendezVousConfirmes(atelier).find((rdv) => rdv.devis === devis);
}

/** Droits de terminer : le gérant, ou le réparateur du rendez-vous confirmé du devis. */
function verifierDroitsTerminer(atelier: Atelier, par: string, devis: string): void {
  const personne = personneDe(atelier, par);
  if (personne.role === "gerant") return;
  if (personne.role !== "reparateur") throw refus("INTERDIT");
  if (rendezVousDuDevis(atelier, devis)?.reparateur !== par) throw refus("INTERDIT");
}

export function terminerReparation(
  atelier: Atelier,
  par: string,
  id: string,
  fin: { date: string; minutes: number },
): Devis {
  verifierDroitsTerminer(atelier, par, id);
  const devis = devisOuErreur(atelier, id);
  const rdv = rendezVousDuDevis(atelier, id);
  if (!rdv) throw refus("PAS_PLANIFIE");
  if (!estEntierMin(fin.minutes, 0)) throw refus("VALEUR_INVALIDE");
  if (jourDe(fin.date, "DATE_INVALIDE") < jourDe(rdv.debut, "DATE_INVALIDE")) throw refus("DATE_INVALIDE");

  devis.statut = "termine";
  rdv.statut = "termine";
  for (const ligne of devis.pieces) {
    const piece = pieceDe(atelier, ligne.reference);
    piece.physique -= ligne.quantite;
    piece.reserve -= ligne.quantite;
  }
  atelier.reparations.set(id, { date: fin.date, minutes: fin.minutes });
  return devis;
}
