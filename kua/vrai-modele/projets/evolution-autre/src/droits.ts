import { refuser, trouver } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import type { Personne, Role } from "./types.ts";

export const GERANT: readonly Role[] = ["gerant"];
export const GUICHET: readonly Role[] = ["accueil", "gerant"];
export const TOUS: readonly Role[] = ["accueil", "gerant", "reparateur"];
export const ATELIER: readonly Role[] = ["reparateur", "gerant"];

export function exigerRole(atelier: Atelier, par: string, roles: readonly Role[]): Personne {
  const personne = trouver(atelier.personnes, par, "PERSONNE_INCONNUE");
  if (!roles.includes(personne.role)) refuser("INTERDIT");
  return personne;
}
