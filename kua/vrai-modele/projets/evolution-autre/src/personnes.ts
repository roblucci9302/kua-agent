import { refus } from "./erreurs.ts";
import { estRole } from "./valeurs.ts";
import type { Atelier } from "./types.ts";

export function ajouterPersonne(atelier: Atelier, personne: { id: string; role: string }): void {
  if (!estRole(personne.role)) throw refus("ROLE_INCONNU");
  if (atelier.personnes.has(personne.id)) throw refus("DEJA_EXISTANT");
  atelier.personnes.set(personne.id, { id: personne.id, role: personne.role });
}
