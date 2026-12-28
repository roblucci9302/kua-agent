import { refuser } from "./erreurs.ts";
import { instant } from "./temps.ts";
import type { RendezVous } from "./types.ts";

const ETABLIS = 2;

type Creneau = { debut: number; fin: number };

const creneauDe = (rdv: RendezVous): Creneau => ({
  debut: instant(rdv.debut, "HORAIRE_INVALIDE"),
  fin: instant(rdv.fin, "HORAIRE_INVALIDE"),
});

/** Le créneau doit être libre pour le réparateur, puis pour les établis. */
export function exigerCreneauLibre(confirmes: readonly RendezVous[], reparateur: string, voulu: Creneau): void {
  const chevauchants = confirmes
    .map((rdv) => ({ reparateur: rdv.reparateur, ...creneauDe(rdv) }))
    .filter((c) => c.debut < voulu.fin && voulu.debut < c.fin);
  if (chevauchants.some((c) => c.reparateur === reparateur)) refuser("CRENEAU_PRIS");
  // L'occupation ne monte qu'au début d'un rendez-vous : ces instants suffisent.
  const instants = [voulu.debut, ...chevauchants.map((c) => c.debut).filter((debut) => debut > voulu.debut)];
  const complet = instants.some((t) => chevauchants.filter((c) => c.debut <= t && t < c.fin).length >= ETABLIS);
  if (complet) refuser("PAS_D_ETABLI");
}
