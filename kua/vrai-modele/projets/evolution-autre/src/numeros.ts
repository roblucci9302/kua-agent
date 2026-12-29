/** Numéro `PREFIXE-AAAA-001` ; le compteur de chaque année repart à 001, sans trou. */
export function prochainNumero(compteur: Map<number, number>, prefixe: "F" | "A", date: string): string {
  const annee = Number(date.slice(0, 4));
  const suivant = (compteur.get(annee) ?? 0) + 1;
  compteur.set(annee, suivant);
  return `${prefixe}-${annee}-${String(suivant).padStart(3, "0")}`;
}
