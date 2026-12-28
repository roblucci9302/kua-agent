import { exigerRole, GUICHET } from "./droits.ts";
import { refuser } from "./erreurs.ts";
import type { Atelier } from "./etat.ts";
import type { Client } from "./types.ts";
import { exigerTexte } from "./valeurs.ts";

export function ajouterClient(atelier: Atelier, par: string, { id, nom }: Client): void {
  exigerRole(atelier, par, GUICHET);
  if (atelier.clients.has(id)) refuser("DEJA_EXISTANT");
  exigerTexte(nom, "NOM_VIDE");
  atelier.clients.set(id, { id, nom });
}
