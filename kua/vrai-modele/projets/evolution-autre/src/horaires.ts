import { jourDeSemaine, MINUTES_PAR_JOUR } from "./temps.ts";

type Plage = { de: number; a: number };

const MATIN: Plage = { de: 9 * 60, a: 12 * 60 };
const APRES_MIDI: Plage = { de: 14 * 60, a: 18 * 60 };
const SAMEDI = 6;
const MARDI = 2;

function plagesDu(semaine: number): Plage[] {
  if (semaine === SAMEDI) return [MATIN];
  return semaine >= MARDI ? [MATIN, APRES_MIDI] : [];
}

export function estOuvert(debut: number, fin: number): boolean {
  const minuit = Math.floor(debut / MINUTES_PAR_JOUR) * MINUTES_PAR_JOUR;
  return plagesDu(jourDeSemaine(debut)).some(({ de, a }) => debut >= minuit + de && fin <= minuit + a);
}
