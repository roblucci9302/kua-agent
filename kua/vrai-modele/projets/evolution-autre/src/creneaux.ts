import { refus } from "./erreurs.ts";
import { MINUTES_PAR_JOUR, instantDe, jourSemaine } from "./temps.ts";
import type { Atelier, RendezVous } from "./types.ts";

export const DUREE_MINIMUM = 30;
export const ETABLIS = 2;

const MATIN: [number, number] = [9 * 60, 12 * 60];
const APRES_MIDI: [number, number] = [14 * 60, 18 * 60];

/** Plages d'ouverture (minutes depuis minuit) du jour de la semaine (0 = dimanche). */
export function plagesDu(semaine: number): Array<[number, number]> {
  if (semaine >= 2 && semaine <= 5) return [MATIN, APRES_MIDI];
  if (semaine === 6) return [MATIN];
  return [];
}

/** Durée d'un rendez-vous : tranches du devis, avec au moins 30 minutes. */
export function dureeRendezVous(minutes: number): number {
  return Math.max(2, Math.ceil(minutes / 15)) * 15;
}

export function verifierOuverture(debut: number, fin: number): void {
  const jour = Math.floor(debut / MINUTES_PAR_JOUR);
  const h = debut - jour * MINUTES_PAR_JOUR;
  const f = fin - jour * MINUTES_PAR_JOUR;
  const ouvert = plagesDu(jourSemaine(jour)).some(([a, b]) => h >= a && f <= b);
  if (!ouvert) throw refus("FERME");
}

export function intervalleDe(rdv: RendezVous): [number, number] {
  return [instantDe(rdv.debut, "DATE_INVALIDE"), instantDe(rdv.fin, "DATE_INVALIDE")];
}

export function rendezVousConfirmes(atelier: Atelier): RendezVous[] {
  return [...atelier.rendezVous.values()].filter((rdv) => rdv.statut === "confirme");
}

export function verifierCreneau(atelier: Atelier, reparateur: string, debut: number, fin: number): void {
  const pris = rendezVousConfirmes(atelier)
    .filter((rdv) => rdv.reparateur === reparateur)
    .map(intervalleDe)
    .some(([a, b]) => a < fin && debut < b);
  if (pris) throw refus("CRENEAU_PRIS");
}

/** Refuse si, à un instant du nouveau créneau, deux rendez-vous confirmés sont déjà en cours. */
export function verifierEtablis(atelier: Atelier, debut: number, fin: number): void {
  const actifs = rendezVousConfirmes(atelier).map(intervalleDe).filter(([a, b]) => a < fin && debut < b);
  const instants = [debut, ...actifs.map(([a]) => a).filter((a) => a >= debut && a < fin)];
  for (const t of instants) {
    const occupes = actifs.filter(([a, b]) => a <= t && t < b).length;
    if (occupes >= ETABLIS) throw refus("PAS_D_ETABLI");
  }
}
