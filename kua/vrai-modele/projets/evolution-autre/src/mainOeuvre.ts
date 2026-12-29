const PRIX_HEURE = 6000;
export const MINUTES_PAR_TRANCHE = 15;
const TRANCHES_MINIMUM = 2;

export function tranches(minutes: number): number {
  if (minutes === 0) return 0;
  return Math.max(TRANCHES_MINIMUM, Math.ceil(minutes / MINUTES_PAR_TRANCHE));
}

export function prixMainOeuvre(minutes: number): number {
  return tranches(minutes) * ((PRIX_HEURE * MINUTES_PAR_TRANCHE) / 60);
}
