const TAUX_TVA = 20;
const TAUX_FIDELITE = 10;

/** Pourcentage d'un montant positif, au centime le plus proche, le demi vers le haut. */
function pourcentage(montant: number, taux: number): number {
  return Math.floor((montant * taux + 50) / 100);
}

export function tvaDe(base: number): number {
  return pourcentage(base, TAUX_TVA);
}

export function remiseFidelite(mainOeuvre: number): number {
  return pourcentage(mainOeuvre, TAUX_FIDELITE);
}

export function enEuros(centimes: number): string {
  const absolu = Math.abs(centimes);
  const signe = centimes < 0 ? "-" : "";
  const reste = String(absolu % 100).padStart(2, "0");
  return `${signe}${Math.floor(absolu / 100)},${reste}`;
}
