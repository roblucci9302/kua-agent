import {
  ajouterClient,
  ajouterPersonne,
  ajouterPiece,
  creerAtelier,
  creerDevis,
  facturer,
  payer,
  accepterDevis,
  prendreRendezVous,
  terminerReparation,
} from "../src/atelier.ts";
import type { Atelier, Facture } from "../src/types.ts";

/** Atelier avec un gérant "g", un accueil "a", trois réparateurs, le client "c1" et les pièces P1 et P2. */
export function atelierDeBase(): Atelier {
  const atelier = creerAtelier();
  ajouterPersonne(atelier, { id: "g", role: "gerant" });
  ajouterPersonne(atelier, { id: "a", role: "accueil" });
  ajouterPersonne(atelier, { id: "r1", role: "reparateur" });
  ajouterPersonne(atelier, { id: "r2", role: "reparateur" });
  ajouterPersonne(atelier, { id: "r3", role: "reparateur" });
  ajouterClient(atelier, "a", { id: "c1", nom: "Dupont" });
  ajouterPiece(atelier, "g", { reference: "P1", prix: 1000, quantite: 100, seuil: 2 });
  ajouterPiece(atelier, "g", { reference: "P2", prix: 250, quantite: 10, seuil: 0 });
  return atelier;
}

/** Code d'erreur levé par l'action, ou `undefined` si elle réussit. */
export function codeDe(action: () => unknown): string | undefined {
  try {
    action();
  } catch (erreur) {
    return erreur instanceof Error && "code" in erreur ? String(erreur.code) : "AUTRE";
  }
  return undefined;
}

/**
 * Répare un appareil de bout en bout (devis accepté, rendez-vous le jour même à 09:00 chez r1,
 * réparation terminée, facture payée en entier). Le jour doit être un mardi.
 */
export function reparer(
  atelier: Atelier,
  options: { client: string; appareil?: string; minutes: number; pieces: Array<{ reference: string; quantite: number }>; jour: string },
): Facture {
  const devis = creerDevis(atelier, "a", {
    client: options.client,
    appareil: options.appareil ?? "Four",
    date: options.jour,
    minutes: options.minutes,
    pieces: options.pieces,
  });
  accepterDevis(atelier, "a", devis.id, options.jour);
  prendreRendezVous(atelier, "a", { devis: devis.id, reparateur: "r1", debut: `${options.jour}T09:00` });
  terminerReparation(atelier, "r1", devis.id, { date: options.jour, minutes: options.minutes });
  const facture = facturer(atelier, "a", devis.id, options.jour);
  payer(atelier, "a", facture.numero, facture.ttc, options.jour);
  return facture;
}
