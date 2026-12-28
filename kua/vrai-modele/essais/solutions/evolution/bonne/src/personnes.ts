import type { Atelier, Role } from "./modele.ts"
import { estVide, refuser } from "./outils.ts"

const ROLES: readonly string[] = ["gerant", "reparateur", "accueil", "apprenti"]
const estRole = (role: string): role is Role => ROLES.includes(role)

export function ajouterPersonne(atelier: Atelier, { id, role }: { id: string; role: string }) {
  if (!estRole(role)) refuser("ROLE_INCONNU")
  if (atelier.personnes.has(id)) refuser("DEJA_EXISTANT")
  atelier.personnes.set(id, role)
}

/** Les droits se vérifient avant tout le reste. Rend le rôle de la personne qui agit. */
export function exiger(atelier: Atelier, par: string, permis: readonly Role[]) {
  const role = atelier.personnes.get(par) ?? refuser("PERSONNE_INCONNUE")
  if (!permis.includes(role)) refuser("INTERDIT")
  return role
}

export const exigerGerant = (atelier: Atelier, par: string) => exiger(atelier, par, ["gerant"])
export const exigerBureau = (atelier: Atelier, par: string) => exiger(atelier, par, ["gerant", "accueil"])

export function ajouterClient(atelier: Atelier, par: string, { id, nom }: { id: string; nom: string }) {
  exigerBureau(atelier, par)
  if (atelier.clients.has(id)) refuser("DEJA_EXISTANT")
  if (estVide(nom)) refuser("NOM_VIDE")
  atelier.clients.set(id, nom)
}
