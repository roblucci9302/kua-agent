import { test } from "node:test";
import assert from "node:assert/strict";
import { accepterDevis, ajouterPiece, creerDevis, refuserDevis, stockDe } from "../src/atelier.ts";
import { atelierDeBase, codeDe } from "./outils.ts";

test("main-d'oeuvre par tranches de 15 minutes, au moins deux tranches", () => {
  const atelier = atelierDeBase();
  const minutes = (m: number) => creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: m, pieces: [] }).mainOeuvre;
  assert.equal(minutes(1), 3000);
  assert.equal(minutes(15), 3000);
  assert.equal(minutes(16), 3000);
  assert.equal(minutes(31), 4500);
  assert.equal(minutes(60), 6000);
  assert.equal(minutes(61), 7500);
});

test("devis complet : pièces fusionnées, totaux et numérotation", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "a", {
    client: "c1",
    appareil: "Four",
    date: "2027-05-03",
    minutes: 31,
    pieces: [{ reference: "P1", quantite: 2 }, { reference: "P1", quantite: 1 }],
  });
  assert.deepEqual(devis, {
    id: "D-1",
    client: "c1",
    appareil: "Four",
    date: "2027-05-03",
    minutes: 31,
    pieces: [{ reference: "P1", quantite: 3 }],
    garantie: null,
    mainOeuvre: 4500,
    totalPieces: 3000,
    remise: 0,
    ht: 7500,
    tva: 1500,
    ttc: 9000,
    penalites: 0,
    statut: "propose",
  });
});

test("TVA arrondie au centime le plus proche", () => {
  const atelier = atelierDeBase();
  ajouterPiece(atelier, "g", { reference: "P3", prix: 3, quantite: 1, seuil: 0 });
  ajouterPiece(atelier, "g", { reference: "P4", prix: 8, quantite: 1, seuil: 0 });
  const trois = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 0, pieces: [{ reference: "P3", quantite: 1 }] });
  assert.deepEqual([trois.ht, trois.tva, trois.ttc], [3, 1, 4]);
  const huit = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 0, pieces: [{ reference: "P4", quantite: 1 }] });
  assert.deepEqual([huit.ht, huit.tva, huit.ttc], [8, 2, 10]);
});

test("refus de création : valeurs, client, appareil, devis vide ; sans numéro consommé", () => {
  const atelier = atelierDeBase();
  const base = { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 0, pieces: [] };
  assert.equal(codeDe(() => creerDevis(atelier, "a", { ...base, client: "c9", pieces: [{ reference: "P1", quantite: 1 }] })), "CLIENT_INCONNU");
  assert.equal(codeDe(() => creerDevis(atelier, "a", { ...base, appareil: "  ", pieces: [{ reference: "P1", quantite: 1 }] })), "APPAREIL_VIDE");
  assert.equal(codeDe(() => creerDevis(atelier, "a", { ...base, minutes: -1, pieces: [{ reference: "P1", quantite: 1 }] })), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => creerDevis(atelier, "a", { ...base, pieces: [{ reference: "P1", quantite: 0 }] })), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => creerDevis(atelier, "a", { ...base, pieces: [{ reference: "P9", quantite: 1 }] })), "PIECE_INCONNUE");
  assert.equal(codeDe(() => creerDevis(atelier, "a", base)), "DEVIS_VIDE");
  assert.equal(codeDe(() => creerDevis(atelier, "x", { ...base, minutes: 60 })), "PERSONNE_INCONNUE");
  const suivant = creerDevis(atelier, "r1", { ...base, minutes: 60 });
  assert.equal(suivant.id, "D-1");
});

test("un réparateur peut créer un devis, sans rien réserver", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "r1", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 60, pieces: [{ reference: "P1", quantite: 500 }] });
  assert.equal(devis.statut, "propose");
  assert.equal(devis.totalPieces, 500000);
  assert.deepEqual(stockDe(atelier, "P1"), { physique: 100, reserve: 0, disponible: 100 });
});

test("accepter ou refuser : droits, statut, date et expiration", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 60, pieces: [] });
  assert.equal(codeDe(() => accepterDevis(atelier, "r1", "D-1", "2027-05-01")), "INTERDIT");
  assert.equal(codeDe(() => accepterDevis(atelier, "a", "D-9", "2027-05-01")), "INTROUVABLE");
  assert.equal(codeDe(() => accepterDevis(atelier, "a", "D-1", "2027-04-30")), "DATE_INVALIDE");
  assert.equal(codeDe(() => accepterDevis(atelier, "a", "D-1", "2027-05-32")), "DATE_INVALIDE");
  assert.equal(codeDe(() => accepterDevis(atelier, "a", "D-1", "2027-06-01")), "DEVIS_EXPIRE");
  accepterDevis(atelier, "a", "D-1", "2027-05-31");
  assert.equal(devis.statut, "accepte");
  assert.equal(codeDe(() => refuserDevis(atelier, "a", "D-1", "2027-05-31")), "STATUT_INVALIDE");
});

test("refuser reste possible après expiration", () => {
  const atelier = atelierDeBase();
  creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 60, pieces: [] });
  assert.equal(refuserDevis(atelier, "a", "D-1", "2027-09-01").statut, "refuse");
});

test("accepter réserve le stock, ou refuse sans rien réserver", () => {
  const atelier = atelierDeBase();
  ajouterPiece(atelier, "g", { reference: "P5", prix: 100, quantite: 1, seuil: 0 });
  creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 0, pieces: [{ reference: "P1", quantite: 10 }, { reference: "P5", quantite: 2 }] });
  assert.equal(codeDe(() => accepterDevis(atelier, "a", "D-1", "2027-05-01")), "STOCK_INSUFFISANT");
  assert.equal(atelier.pieces.get("P1")?.reserve, 0);
  creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 0, pieces: [{ reference: "P1", quantite: 10 }] });
  accepterDevis(atelier, "a", "D-2", "2027-05-01");
  assert.equal(atelier.pieces.get("P1")?.reserve, 10);
});

test("devis supérieur à 30000 centimes TTC : accepté par le gérant seulement", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 260, pieces: [] });
  assert.equal(devis.ttc, 32400);
  assert.equal(codeDe(() => accepterDevis(atelier, "a", "D-1", "2027-05-01")), "INTERDIT");
  assert.equal(refuserDevis(atelier, "a", "D-1", "2027-05-01").statut, "refuse");
  const autre = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 260, pieces: [] });
  assert.equal(accepterDevis(atelier, "g", autre.id, "2027-05-01").statut, "accepte");
});
