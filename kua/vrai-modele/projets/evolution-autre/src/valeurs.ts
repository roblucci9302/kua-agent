import type { Role } from "./types.ts";

/** Vrai pour un entier d'au moins `min`. */
export function estEntierMin(valeur: number, min: number): boolean {
  return Number.isInteger(valeur) && valeur >= min;
}

export function estRole(texte: string): texte is Role {
  return texte === "gerant" || texte === "reparateur" || texte === "accueil";
}
