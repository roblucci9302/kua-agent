import { refus } from "./erreurs.ts";
import { ACCUEIL_ET_GERANT, exigerRole } from "./droits.ts";
import type { Atelier, Client } from "./types.ts";

export function ajouterClient(atelier: Atelier, par: string, client: Client): void {
  exigerRole(atelier, par, ACCUEIL_ET_GERANT);
  if (atelier.clients.has(client.id)) throw refus("DEJA_EXISTANT");
  if (client.nom.trim() === "") throw refus("NOM_VIDE");
  atelier.clients.set(client.id, { id: client.id, nom: client.nom });
}

export function nomDuClient(atelier: Atelier, id: string): string {
  return atelier.clients.get(id)?.nom ?? "";
}
