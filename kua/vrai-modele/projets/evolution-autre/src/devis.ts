import { trouver } from "./erreurs.ts";
import type { Atelier, Dossier } from "./etat.ts";
import type { Devis } from "./types.ts";

export function dossierDe(atelier: Atelier, id: string): Dossier {
  return trouver(atelier.dossiers, id, "INTROUVABLE");
}

/** Une copie : l'appelant ne peut pas modifier l'atelier à travers elle. */
export function copieDevis(devis: Devis): Devis {
  return structuredClone(devis);
}

export function devisDe(atelier: Atelier, id: string): Devis {
  return copieDevis(dossierDe(atelier, id).devis);
}
