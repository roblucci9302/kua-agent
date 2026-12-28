import { refuser } from "./erreurs.ts";
import type { CodeRefus } from "./erreurs.ts";

// L'heure locale sans changement d'heure se calcule comme de l'UTC.
const MINUTE = 60_000;
export const MINUTES_PAR_JOUR = 24 * 60;

/** Minutes depuis l'époque ; refuse un instant mal écrit ou inexistant. */
export function instant(texte: string, code: CodeRefus): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(texte)) refuser(code);
  const millis = Date.parse(`${texte}:00Z`);
  if (Number.isNaN(millis) || ecrireInstant(millis / MINUTE) !== texte) refuser(code);
  return millis / MINUTE;
}

export function ecrireInstant(minutes: number): string {
  return new Date(minutes * MINUTE).toISOString().slice(0, 16);
}

/** Nombre de jours depuis l'époque. */
export function jour(texte: string): number {
  return instant(`${texte}T00:00`, "DATE_INVALIDE") / MINUTES_PAR_JOUR;
}

/** 0 pour dimanche, 6 pour samedi. */
export function jourDeSemaine(minutes: number): number {
  return new Date(minutes * MINUTE).getUTCDay();
}

export function jourDe(instantEcrit: string): string {
  return instantEcrit.slice(0, 10);
}
