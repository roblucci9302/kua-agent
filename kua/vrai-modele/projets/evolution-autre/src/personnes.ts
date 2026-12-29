import { refuser } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import type { Role } from "./types.ts";

const ROLES: readonly Role[] = ["gerant", "reparateur", "accueil"];

function estRole(role: string): role is Role {
  return (ROLES as readonly string[]).includes(role);
}

export function ajouterPersonne(atelier: Atelier, { id, role }: { id: string; role: string }): void {
  if (!estRole(role)) refuser("ROLE_INCONNU");
  if (atelier.personnes.has(id)) refuser("DEJA_EXISTANT");
  atelier.personnes.set(id, { id, role });
}
