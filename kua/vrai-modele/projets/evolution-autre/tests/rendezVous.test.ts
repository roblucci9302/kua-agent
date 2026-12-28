import assert from "node:assert/strict";
import { test } from "node:test";
import * as a from "../src/atelier.ts";
import { accepte, atelierPret, devis, MARDI, refuse, rendezVous } from "./outils.ts";

test("conditions et horaires d'ouverture", () => {
  const atelier = atelierPret();
  refuse(() => rendezVous(atelier, devis(atelier).id), "STATUT_INVALIDE");
  const { id } = accepte(atelier);
  refuse(() => rendezVous(atelier, id, `${MARDI}T09:00`, "acc"), "PAS_REPARATEUR");
  refuse(() => rendezVous(atelier, id, `${MARDI}T09:10`), "HORAIRE_INVALIDE");
  const fermes = [`${MARDI}T08:45`, `${MARDI}T11:15`, `${MARDI}T13:45`, `${MARDI}T17:15`];
  for (const debut of [...fermes, "2027-05-08T14:00", "2027-05-09T09:00", "2027-05-10T09:00"]) {
    refuse(() => rendezVous(atelier, id, debut), "FERME");
  }
  assert.equal(rendezVous(atelier, id, `${MARDI}T17:00`).fin, `${MARDI}T18:00`);
  refuse(() => rendezVous(atelier, id, "2027-05-08T11:00"), "DEJA_PLANIFIE");
});

test("durées : sans main-d'œuvre 30 minutes, samedi matin", () => {
  const atelier = atelierPret();
  const { id } = accepte(atelier, { minutes: 0, pieces: [{ reference: "joint", quantite: 1 }] });
  assert.equal(rendezVous(atelier, id, "2027-05-08T11:30").fin, "2027-05-08T12:00");
});

test("chevauchements et établis", () => {
  const atelier = atelierPret();
  rendezVous(atelier, accepte(atelier).id, `${MARDI}T09:00`, "r1");
  const { id } = accepte(atelier);
  refuse(() => rendezVous(atelier, id, `${MARDI}T09:45`, "r1"), "CRENEAU_PRIS");
  rendezVous(atelier, id, `${MARDI}T10:00`, "r1");
  rendezVous(atelier, accepte(atelier).id, `${MARDI}T09:30`, "r2");
  const autre = accepte(atelier).id;
  refuse(() => rendezVous(atelier, autre, `${MARDI}T09:30`, "r3"), "PAS_D_ETABLI");
  assert.equal(rendezVous(atelier, autre, `${MARDI}T10:30`, "r3").statut, "confirme");
});

test("annulation : pénalité sous 24 heures, sauf gérant", () => {
  const atelier = atelierPret();
  const { id } = accepte(atelier);
  const debut = "2027-05-05T09:00";
  const annuler = (par: string, maintenant: string) =>
    a.annulerRendezVous(atelier, par, rendezVous(atelier, id, debut).id, maintenant);
  annuler("acc", "2027-05-04T09:00");
  assert.equal(a.devisDe(atelier, id).penalites, 0);
  annuler("acc", "2027-05-04T09:01");
  annuler("acc", "2027-05-05T08:59");
  annuler("g", "2027-05-05T08:00");
  assert.equal(a.devisDe(atelier, id).penalites, 3000);
  const rdv = rendezVous(atelier, id, debut);
  refuse(() => a.annulerRendezVous(atelier, "acc", rdv.id, debut), "TROP_TARD");
  refuse(() => a.annulerRendezVous(atelier, "acc", "R-99", debut), "INTROUVABLE");
  a.annulerRendezVous(atelier, "g", rdv.id, "2027-05-01T09:00");
  refuse(() => a.annulerRendezVous(atelier, "g", rdv.id, "2027-05-01T09:00"), "STATUT_INVALIDE");
});

test("planning d'un réparateur, trié", () => {
  const atelier = atelierPret();
  const tard = rendezVous(atelier, accepte(atelier).id, `${MARDI}T14:00`);
  const tot = rendezVous(atelier, accepte(atelier).id, `${MARDI}T09:00`);
  rendezVous(atelier, accepte(atelier).id, "2027-05-05T09:00");
  assert.deepEqual(a.rendezVousDe(atelier, "r1", MARDI), [tot, tard]);
});

test("terminer : qui, quand, et sortie du stock", () => {
  const atelier = atelierPret();
  const { id } = accepte(atelier, { pieces: [{ reference: "joint", quantite: 2 }] });
  const fin = { date: MARDI, minutes: 0 };
  refuse(() => a.terminerReparation(atelier, "g", id, fin), "PAS_PLANIFIE");
  rendezVous(atelier, id);
  refuse(() => a.terminerReparation(atelier, "acc", id, fin), "INTERDIT");
  refuse(() => a.terminerReparation(atelier, "r2", id, fin), "INTERDIT");
  refuse(() => a.terminerReparation(atelier, "r1", id, { ...fin, date: "2027-05-03" }), "DATE_INVALIDE");
  refuse(() => a.terminerReparation(atelier, "r1", id, { ...fin, minutes: -1 }), "VALEUR_INVALIDE");
  assert.equal(a.terminerReparation(atelier, "r1", id, fin).statut, "termine");
  assert.deepEqual(a.stockDe(atelier, "joint"), { physique: 8, reserve: 0, disponible: 8 });
  assert.deepEqual(a.rendezVousDe(atelier, "r1", MARDI), []);
});
