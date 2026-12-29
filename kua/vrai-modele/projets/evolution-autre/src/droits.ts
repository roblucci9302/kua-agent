import { refus } from "./erreurs.ts";
import type { Atelier, Personne, Role } from "./types.ts";

export const GERANT: Role[] = ["gerant"];
export const ACCUEIL_ET_GERANT: Role[] = ["accueil", "gerant"];
export const TOUS_LES_ROLES: Role[] = ["gerant", "reparateur", "accueil"];

export function personneDe(atelier: Atelier, par: string): Personne {
  const personne = atelier.personnes.get(par);
  if (!personne) throw refus("PERSONNE_INCONNUE");
  return personne;
}

/** Vérifie que `par` existe et a un des rôles demandés ; sinon `INTERDIT`. */
export function exigerRole(atelier: Atelier, par: string, roles: Role[]): Personne {
  const personne = personneDe(atelier, par);
  if (!roles.includes(personne.role)) throw refus("INTERDIT");
  return personne;
}
