import assert from "node:assert/strict";
import { test } from "node:test";
import * as a from "../src/atelier.ts";
import { accepte, atelierPret, devis, facturePayee, MARDI, refuse } from "./outils.ts";

test("chiffrage, lignes regroupées, numérotation", () => {
  const atelier = atelierPret();
  refuse(() => devis(atelier, { minutes: 0 }), "DEVIS_VIDE");
  const lignes = [{ reference: "joint", quantite: 1 }, { reference: "joint", quantite: 2 }];
  assert.deepEqual(devis(atelier, { minutes: 31, pieces: lignes }), {
    id: "D-1", client: "c1", appareil: "grille-pain", date: MARDI, minutes: 31,
    pieces: [{ reference: "joint", quantite: 3 }], garantie: null,
    mainOeuvre: 4500, totalPieces: 750, remise: 0, ht: 5250, tva: 1050, ttc: 6300,
    penalites: 0, statut: "propose",
  });
  a.changerPrix(atelier, "g", "joint", 999);
  assert.equal(a.devisDe(atelier, "D-1").totalPieces, 750);
});

test("tranches de main-d'œuvre", () => {
  const atelier = atelierPret();
  const cas = [[1, 3000], [30, 3000], [31, 4500], [45, 4500], [46, 6000]] as const;
  for (const [minutes, prix] of cas) assert.equal(devis(atelier, { minutes }).mainOeuvre, prix);
});

test("refus de création", () => {
  const atelier = atelierPret();
  refuse(() => devis(atelier, { client: "c9" }), "CLIENT_INCONNU");
  refuse(() => a.creerDevis(atelier, "r1", { client: "c1", appareil: " ", date: MARDI, minutes: 1, pieces: [] }), "APPAREIL_VIDE");
  refuse(() => devis(atelier, { minutes: -1 }), "VALEUR_INVALIDE");
  refuse(() => devis(atelier, { pieces: [{ reference: "joint", quantite: 0 }] }), "VALEUR_INVALIDE");
  refuse(() => devis(atelier, { pieces: [{ reference: "rien", quantite: 1 }] }), "PIECE_INCONNUE");
  assert.equal(devis(atelier).id, "D-1");
});

test("validité de 30 jours et date antérieure", () => {
  const atelier = atelierPret();
  const { id } = devis(atelier);
  refuse(() => a.accepterDevis(atelier, "acc", id, "2027-05-03"), "DATE_INVALIDE");
  refuse(() => a.accepterDevis(atelier, "acc", id, "2027-06-04"), "DEVIS_EXPIRE");
  assert.equal(a.accepterDevis(atelier, "acc", id, "2027-06-03").statut, "accepte");
  refuse(() => a.refuserDevis(atelier, "acc", id, "2027-06-03"), "STATUT_INVALIDE");
  assert.equal(a.refuserDevis(atelier, "acc", devis(atelier).id, "2027-09-01").statut, "refuse");
  refuse(() => a.accepterDevis(atelier, "g", "D-9", MARDI), "INTROUVABLE");
});

test("réservation entière ou nulle", () => {
  const atelier = atelierPret();
  const pieces = [{ reference: "joint", quantite: 1 }, { reference: "moteur", quantite: 4 }];
  const { id } = devis(atelier, { pieces });
  refuse(() => a.accepterDevis(atelier, "g", id, MARDI), "STOCK_INSUFFISANT");
  assert.equal(a.stockDe(atelier, "joint").reserve, 0);
  assert.equal(a.devisDe(atelier, id).statut, "propose");
  a.recevoir(atelier, "g", "moteur", 1);
  a.accepterDevis(atelier, "g", id, MARDI);
  assert.deepEqual(a.stockDe(atelier, "moteur"), { physique: 4, reserve: 4, disponible: 0 });
});

test("plafond de l'accueil : 30000 oui, au-delà non", () => {
  const atelier = atelierPret();
  a.ajouterPiece(atelier, "g", { reference: "pile", prix: 25_000, quantite: 1, seuil: 0 });
  a.ajouterPiece(atelier, "g", { reference: "cher", prix: 25_001, quantite: 1, seuil: 0 });
  const juste = devis(atelier, { minutes: 0, pieces: [{ reference: "pile", quantite: 1 }] });
  const trop = devis(atelier, { minutes: 0, pieces: [{ reference: "cher", quantite: 1 }] });
  assert.equal(juste.ttc, 30_000);
  assert.equal(a.accepterDevis(atelier, "acc", juste.id, MARDI).statut, "accepte");
  refuse(() => a.accepterDevis(atelier, "acc", trop.id, "2027-01-01"), "INTERDIT");
  refuse(() => a.accepterDevis(atelier, "r1", trop.id, MARDI), "INTERDIT");
  assert.equal(a.refuserDevis(atelier, "acc", trop.id, MARDI).statut, "refuse");
});

test("fidélité à partir de 3 factures payées", () => {
  const atelier = atelierPret();
  facturePayee(atelier, { date: "2027-05-04" });
  facturePayee(atelier, { date: "2027-05-05" });
  assert.equal(devis(atelier).remise, 0);
  const troisieme = facturePayee(atelier, { date: "2027-05-06" });
  assert.equal(accepte(atelier, { minutes: 45 }).remise, 450);
  a.faireAvoir(atelier, "g", troisieme.numero, "2027-05-06");
  assert.equal(devis(atelier).remise, 0);
});

test("garantie : conditions, pièces offertes, 7 jours", () => {
  const atelier = atelierPret();
  const origine = facturePayee(atelier, { pieces: [{ reference: "joint", quantite: 1 }] });
  const garantie = origine.numero;
  refuse(() => devis(atelier, { garantie: "F-2027-999" }), "GARANTIE_REFUSEE");
  refuse(() => devis(atelier, { garantie, client: "c2" }), "GARANTIE_REFUSEE");
  refuse(() => devis(atelier, { garantie, date: "2027-08-03" }), "GARANTIE_REFUSEE");
  const d = devis(atelier, { garantie, date: "2027-08-02", pieces: [{ reference: "joint", quantite: 3 }] });
  assert.deepEqual([d.mainOeuvre, d.totalPieces, d.remise, d.ttc], [0, 500, 0, 600]);
  refuse(() => a.accepterDevis(atelier, "acc", d.id, "2027-08-10"), "DEVIS_EXPIRE");
  assert.equal(a.accepterDevis(atelier, "acc", d.id, "2027-08-09").statut, "accepte");
});
