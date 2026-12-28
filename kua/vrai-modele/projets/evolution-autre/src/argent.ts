export const TARIF_HEURE = 6000;
export const TRANCHE_MINUTES = 15;
export const CENTIMES_PAR_TRANCHE = (TARIF_HEURE * TRANCHE_MINUTES) / 60;
export const TAUX_TVA = 20;
export const TAUX_REMISE = 10;

/** Quotient `num / den` (positifs) arrondi au plus proche, le demi vers le haut. */
export function arrondi(num: number, den: number): number {
  return Math.floor((2 * num + den) / (2 * den));
}

export function pourcentArrondi(montant: number, taux: number): number {
  return arrondi(montant * taux, 100);
}

/** Tranches de 15 minutes dues pour une durée de main-d'œuvre : au moins deux dès qu'il y a du temps. */
export function tranchesDues(minutes: number): number {
  if (minutes <= 0) return 0;
  return Math.max(2, Math.ceil(minutes / TRANCHE_MINUTES));
}

export function mainOeuvre(minutes: number): number {
  return tranchesDues(minutes) * CENTIMES_PAR_TRANCHE;
}

/** Tva et ttc d'un montant HT ; les pénalités sont hors TVA. */
export function taxes(ht: number, penalites: number): { tva: number; ttc: number } {
  const tva = pourcentArrondi(ht - penalites, TAUX_TVA);
  return { tva, ttc: ht + tva };
}

/** Montant en centimes écrit en euros, avec virgule et deux décimales. */
export function euros(centimes: number): string {
  const signe = centimes < 0 ? "-" : "";
  const valeur = Math.abs(centimes);
  return `${signe}${Math.floor(valeur / 100)},${String(valeur % 100).padStart(2, "0")}`;
}
