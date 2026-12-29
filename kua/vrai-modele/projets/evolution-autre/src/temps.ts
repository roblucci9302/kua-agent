import { refus, type CodeErreur } from "./erreurs.ts";

export const MINUTES_PAR_JOUR = 1440;

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

function joursDuMois(annee: number, mois: number): number {
  return new Date(Date.UTC(annee, mois, 0)).getUTCDate();
}

// Algorithme de calendrier grégorien en jours depuis le 1er janvier 1970 (heure locale, sans fuseau).
function jourDepuisEpoque(annee: number, mois: number, jour: number): number {
  const a = mois <= 2 ? annee - 1 : annee;
  const ere = Math.floor(a / 400);
  const anneeDansEre = a - ere * 400;
  const m = mois > 2 ? mois - 3 : mois + 9;
  const jourDansAnnee = Math.floor((153 * m + 2) / 5) + jour - 1;
  const jourDansEre = anneeDansEre * 365 + Math.floor(anneeDansEre / 4) - Math.floor(anneeDansEre / 100) + jourDansAnnee;
  return ere * 146097 + jourDansEre - 719468;
}

function deux(n: number): string {
  return String(n).padStart(2, "0");
}

/** Minutes écoulées depuis l'époque, pour `"AAAA-MM-JJ"` ou `"AAAA-MM-JJTHH:MM"`. Refus avec `code` sinon. */
export function instantDe(texte: string, code: CodeErreur): number {
  const m = INSTANT.exec(texte);
  if (!m) throw refus(code);
  const annee = Number(m[1]);
  const mois = Number(m[2]);
  const jour = Number(m[3]);
  const heure = m[4] === undefined ? 0 : Number(m[4]);
  const minute = m[5] === undefined ? 0 : Number(m[5]);
  const valide = mois >= 1 && mois <= 12 && jour >= 1 && jour <= joursDuMois(annee, mois) && heure <= 23 && minute <= 59;
  if (!valide) throw refus(code);
  return jourDepuisEpoque(annee, mois, jour) * MINUTES_PAR_JOUR + heure * 60 + minute;
}

/** Numéro du jour (depuis l'époque) d'un jour ou d'un instant. */
export function jourDe(texte: string, code: CodeErreur): number {
  return Math.floor(instantDe(texte, code) / MINUTES_PAR_JOUR);
}

export function jourSemaine(jour: number): number {
  return (((jour + 4) % 7) + 7) % 7;
}

export function versJour(jour: number): string {
  const z = jour + 719468;
  const ere = Math.floor(z / 146097);
  const doe = z - ere * 146097;
  const anneeBase = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * anneeBase + Math.floor(anneeBase / 4) - Math.floor(anneeBase / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const jourDuMois = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const mois = mp < 10 ? mp + 3 : mp - 9;
  const annee = anneeBase + ere * 400 + (mois <= 2 ? 1 : 0);
  return `${annee}-${deux(mois)}-${deux(jourDuMois)}`;
}

export function versInstant(minutes: number): string {
  const jour = Math.floor(minutes / MINUTES_PAR_JOUR);
  const reste = minutes - jour * MINUTES_PAR_JOUR;
  return `${versJour(jour)}T${deux(Math.floor(reste / 60))}:${deux(reste % 60)}`;
}
