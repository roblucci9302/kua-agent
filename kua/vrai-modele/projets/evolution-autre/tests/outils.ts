import assert from "node:assert/strict";
import * as a from "../src/atelier.ts";
import type { Atelier, CodeRefus, LignePiece } from "../src/atelier.ts";

/** 2027-05-04 est un mardi. */
export const MARDI = "2027-05-04";

export function refuse(action: () => unknown, code: CodeRefus): void {
  assert.throws(action, { code });
}

export function atelierPret(): Atelier {
  const atelier = a.creerAtelier();
  a.ajouterPersonne(atelier, { id: "g", role: "gerant" });
  a.ajouterPersonne(atelier, { id: "acc", role: "accueil" });
  for (const id of ["r1", "r2", "r3"]) a.ajouterPersonne(atelier, { id, role: "reparateur" });
  a.ajouterClient(atelier, "acc", { id: "c1", nom: "Durand" });
  a.ajouterClient(atelier, "acc", { id: "c2", nom: "Martin" });
  a.ajouterPiece(atelier, "g", { reference: "joint", prix: 250, quantite: 10, seuil: 2 });
  a.ajouterPiece(atelier, "g", { reference: "moteur", prix: 20_000, quantite: 3, seuil: 0 });
  return atelier;
}

type Options = { client?: string; date?: string; minutes?: number; pieces?: LignePiece[]; garantie?: string };

export function devis(atelier: Atelier, options: Options = {}) {
  const demande = { client: "c1", appareil: "grille-pain", date: MARDI, minutes: 60, pieces: [], ...options };
  return a.creerDevis(atelier, "g", demande);
}

export function accepte(atelier: Atelier, options: Options = {}) {
  const { id, date } = devis(atelier, options);
  return a.accepterDevis(atelier, "g", id, date);
}

export function rendezVous(atelier: Atelier, id: string, debut = `${MARDI}T09:00`, reparateur = "r1") {
  return a.prendreRendezVous(atelier, "acc", { devis: id, reparateur, debut });
}

/** Devis accepté, planifié le jour de sa date, réparé et facturé ce jour-là. */
export function facture(atelier: Atelier, options: Options = {}) {
  const d = accepte(atelier, options);
  rendezVous(atelier, d.id, `${d.date}T09:00`);
  a.terminerReparation(atelier, "r1", d.id, { date: d.date, minutes: d.minutes });
  return a.facturer(atelier, "acc", d.id, d.date);
}

export function facturePayee(atelier: Atelier, options: Options = {}) {
  const f = facture(atelier, options);
  return f.reste === 0 ? f : a.payer(atelier, "acc", f.numero, f.reste, f.date);
}
