import { refuser } from "./erreurs.ts";
import type { CodeRefus } from "./erreurs.ts";

export function exigerEntier(valeur: number, minimum: number): void {
  if (!Number.isSafeInteger(valeur) || valeur < minimum) refuser("VALEUR_INVALIDE");
}

export function exigerTexte(texte: string, code: CodeRefus): void {
  if (texte.trim() === "") refuser(code);
}
