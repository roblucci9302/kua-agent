const MINUTES_PAR_JOUR = 24 * 60;
const PRIX_TRANCHE = 1500; // 6000 centimes l'heure

/** Minutes écoulées depuis 1970 pour un jour ou un instant, sans changement d'heure. */
export function enMinutes(instant: string): number {
  const [jour, heure = "00:00"] = instant.split("T");
  const [annee, mois, quantieme] = jour.split("-").map(Number);
  const [heures, minutes] = heure.split(":").map(Number);
  return Date.UTC(annee, mois - 1, quantieme, heures, minutes) / 60000;
}

export function enInstant(minutes: number): string {
  return new Date(minutes * 60000).toISOString().slice(0, 16);
}

export function joursEntre(debut: string, fin: string): number {
  return (enMinutes(fin) - enMinutes(debut)) / MINUTES_PAR_JOUR;
}

/** 0 pour dimanche, 6 pour samedi. */
export function jourDeSemaine(instant: string): number {
  return new Date(enMinutes(instant) * 60000).getUTCDay();
}

export function tranches(minutes: number): number {
  return minutes === 0 ? 0 : Math.max(2, Math.ceil(minutes / 15));
}

export function mainOeuvrePour(minutes: number): number {
  return tranches(minutes) * PRIX_TRANCHE;
}

/** Arrondi au centime le plus proche, le demi vers le haut. */
export function pourcentage(montant: number, taux: number): number {
  return Math.floor((montant * taux + 50) / 100);
}

export function enEuros(centimes: number): string {
  const absolu = Math.abs(centimes);
  const signe = centimes < 0 ? "-" : "";
  return `${signe}${Math.floor(absolu / 100)},${String(absolu % 100).padStart(2, "0")}`;
}
