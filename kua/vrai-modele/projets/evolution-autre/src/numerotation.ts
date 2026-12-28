/** `F-2027-001` : un compteur par année, à la suite des numéros déjà pris. */
export function numeroSuivant(prefixe: "F" | "A", date: string, pris: Iterable<string>): string {
  const serie = `${prefixe}-${date.slice(0, 4)}-`;
  const rang = [...pris].filter((numero) => numero.startsWith(serie)).length + 1;
  return `${serie}${String(rang).padStart(3, "0")}`;
}
