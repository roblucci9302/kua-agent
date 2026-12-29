import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accepterDevis,
  annulerRendezVous,
  creerDevis,
  prendreRendezVous,
  rendezVousDe,
  terminerReparation,
} from "../src/atelier.ts";
import { atelierDeBase, codeDe } from "./outils.ts";

/** Crée un devis de `minutes` minutes, accepté le 3 mai 2027 (lundi). */
function devisAccepte(atelier: ReturnType<typeof atelierDeBase>, minutes: number): string {
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes, pieces: [] });
  accepterDevis(atelier, "a", devis.id, "2027-05-03");
  return devis.id;
}

test("prise de rendez-vous : durée, fin et identifiant", () => {
  const atelier = atelierDeBase();
  const id = devisAccepte(atelier, 60);
  const rdv = prendreRendezVous(atelier, "a", { devis: id, reparateur: "r1", debut: "2027-05-04T09:00" });
  assert.deepEqual(rdv, { id: "RDV-1", devis: id, reparateur: "r1", debut: "2027-05-04T09:00", fin: "2027-05-04T10:00", statut: "confirme" });
});

test("durée minimale de 30 minutes pour un devis à 0 minute", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 0, pieces: [{ reference: "P1", quantite: 1 }] });
  accepterDevis(atelier, "a", devis.id, "2027-05-03");
  assert.equal(prendreRendezVous(atelier, "a", { devis: devis.id, reparateur: "r1", debut: "2027-05-04T09:00" }).fin, "2027-05-04T09:30");
});

test("horaires : quart d'heure refusé, jour fermé, bornes des plages comprises", () => {
  const atelier = atelierDeBase();
  const prendre = (debut: string) => codeDe(() => prendreRendezVous(atelier, "a", { devis: devisAccepte(atelier, 60), reparateur: "r1", debut }));
  assert.equal(prendre("2027-05-04T09:10"), "HORAIRE_INVALIDE");
  assert.equal(prendre("2027-05-03T09:00"), "FERME");
  assert.equal(prendre("2027-05-04T11:30"), "FERME");
  assert.equal(prendre("2027-05-04T17:15"), "FERME");
  assert.equal(prendre("2027-05-08T14:00"), "FERME");
  assert.equal(prendre("2027-05-08T12:00"), "FERME");
  assert.equal(prendre("2027-05-04T11:00"), undefined);
  assert.equal(prendre("2027-05-04T17:00"), undefined);
});

test("le samedi, seule la plage du matin est ouverte", () => {
  const atelier = atelierDeBase();
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: devisAccepte(atelier, 60), reparateur: "r1", debut: "2027-05-08T11:00" })), undefined);
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: devisAccepte(atelier, 60), reparateur: "r2", debut: "2027-05-08T14:00" })), "FERME");
});

test("refus de prise : devis, statut et réparateur", () => {
  const atelier = atelierDeBase();
  const id = devisAccepte(atelier, 60);
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: "D-9", reparateur: "r1", debut: "2027-05-04T09:00" })), "INTROUVABLE");
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: id, reparateur: "a", debut: "2027-05-04T09:00" })), "PAS_REPARATEUR");
  assert.equal(codeDe(() => prendreRendezVous(atelier, "r1", { devis: id, reparateur: "r1", debut: "2027-05-04T09:00" })), "INTERDIT");
  creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 60, pieces: [] });
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: "D-2", reparateur: "r1", debut: "2027-05-04T09:00" })), "STATUT_INVALIDE");
});

test("un réparateur ne se chevauche pas, mais peut enchaîner ; un devis n'a qu'un rendez-vous", () => {
  const atelier = atelierDeBase();
  const id = devisAccepte(atelier, 60);
  const autre = devisAccepte(atelier, 60);
  prendreRendezVous(atelier, "a", { devis: id, reparateur: "r1", debut: "2027-05-04T09:00" });
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: autre, reparateur: "r1", debut: "2027-05-04T09:30" })), "CRENEAU_PRIS");
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: id, reparateur: "r2", debut: "2027-05-04T11:00" })), "DEJA_PLANIFIE");
  assert.equal(prendreRendezVous(atelier, "a", { devis: autre, reparateur: "r1", debut: "2027-05-04T10:00" }).fin, "2027-05-04T11:00");
});

test("à tout instant, deux établis au plus", () => {
  const atelier = atelierDeBase();
  prendreRendezVous(atelier, "a", { devis: devisAccepte(atelier, 60), reparateur: "r1", debut: "2027-05-04T09:00" });
  prendreRendezVous(atelier, "a", { devis: devisAccepte(atelier, 60), reparateur: "r2", debut: "2027-05-04T09:00" });
  const troisieme = devisAccepte(atelier, 60);
  assert.equal(codeDe(() => prendreRendezVous(atelier, "a", { devis: troisieme, reparateur: "r3", debut: "2027-05-04T09:30" })), "PAS_D_ETABLI");
  assert.equal(prendreRendezVous(atelier, "a", { devis: troisieme, reparateur: "r3", debut: "2027-05-04T10:00" }).statut, "confirme");
});

test("annulation : pénalité sous 24 heures seulement, pas pour le gérant", () => {
  const atelier = atelierDeBase();
  const id = devisAccepte(atelier, 60);
  prendreRendezVous(atelier, "a", { devis: id, reparateur: "r1", debut: "2027-05-04T09:00" });
  assert.equal(codeDe(() => annulerRendezVous(atelier, "a", "RDV-1", "2027-05-04T09:00")), "TROP_TARD");
  assert.equal(codeDe(() => annulerRendezVous(atelier, "a", "RDV-9", "2027-05-03T09:00")), "INTROUVABLE");
  annulerRendezVous(atelier, "a", "RDV-1", "2027-05-03T09:00");
  assert.equal(atelier.devis.get(id)?.penalites, 0);
  assert.equal(codeDe(() => annulerRendezVous(atelier, "a", "RDV-1", "2027-05-03T09:00")), "STATUT_INVALIDE");

  prendreRendezVous(atelier, "a", { devis: id, reparateur: "r1", debut: "2027-05-04T14:00" });
  annulerRendezVous(atelier, "a", "RDV-2", "2027-05-03T14:01");
  assert.equal(atelier.devis.get(id)?.penalites, 1500);

  prendreRendezVous(atelier, "a", { devis: id, reparateur: "r1", debut: "2027-05-04T14:00" });
  annulerRendezVous(atelier, "g", "RDV-3", "2027-05-04T13:00");
  assert.equal(atelier.devis.get(id)?.penalites, 1500);
});

test("rendezVousDe : confirmés du réparateur ce jour-là, du plus tôt au plus tard", () => {
  const atelier = atelierDeBase();
  const id = devisAccepte(atelier, 60);
  prendreRendezVous(atelier, "a", { devis: id, reparateur: "r1", debut: "2027-05-04T14:00" });
  prendreRendezVous(atelier, "a", { devis: devisAccepte(atelier, 60), reparateur: "r1", debut: "2027-05-04T09:00" });
  prendreRendezVous(atelier, "a", { devis: devisAccepte(atelier, 60), reparateur: "r2", debut: "2027-05-04T10:00" });
  assert.deepEqual(rendezVousDe(atelier, "r1", "2027-05-04").map((r) => r.debut), ["2027-05-04T09:00", "2027-05-04T14:00"]);
  assert.deepEqual(rendezVousDe(atelier, "r1", "2027-05-05"), []);
});

test("terminer : seul le réparateur du rendez-vous ou le gérant, et sort le stock", () => {
  const atelier = atelierDeBase();
  const id = devisAccepte(atelier, 60);
  creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 60, pieces: [{ reference: "P2", quantite: 2 }] });
  const avecPieces = "D-2";
  accepterDevis(atelier, "a", avecPieces, "2027-05-03");
  prendreRendezVous(atelier, "a", { devis: avecPieces, reparateur: "r1", debut: "2027-05-04T09:00" });
  const fin = { date: "2027-05-04", minutes: 40 };
  assert.equal(codeDe(() => terminerReparation(atelier, "r2", avecPieces, fin)), "INTERDIT");
  assert.equal(codeDe(() => terminerReparation(atelier, "a", avecPieces, fin)), "INTERDIT");
  assert.equal(codeDe(() => terminerReparation(atelier, "r1", id, fin)), "INTERDIT");
  assert.equal(codeDe(() => terminerReparation(atelier, "g", id, fin)), "PAS_PLANIFIE");
  assert.equal(codeDe(() => terminerReparation(atelier, "r1", avecPieces, { date: "2027-05-03", minutes: 40 })), "DATE_INVALIDE");
  assert.equal(codeDe(() => terminerReparation(atelier, "r1", avecPieces, { date: "2027-05-04", minutes: -1 })), "VALEUR_INVALIDE");
  terminerReparation(atelier, "r1", avecPieces, fin);
  assert.equal(atelier.devis.get(avecPieces)?.statut, "termine");
  assert.equal(atelier.rendezVous.get("RDV-1")?.statut, "termine");
  assert.deepEqual([atelier.pieces.get("P2")?.physique, atelier.pieces.get("P2")?.reserve], [8, 0]);
});
