/** Dates locales, de la forme "2027-05-04T14:00" : elles se comparent comme du texte. */
export type Creneau = { debut: string; fin: string }

export function seChevauchent(a: Creneau, b: Creneau): boolean {
  return a.debut <= b.fin && b.debut <= a.fin
}
