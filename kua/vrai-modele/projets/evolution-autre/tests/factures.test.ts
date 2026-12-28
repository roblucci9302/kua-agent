import assert from "node:assert/strict";
import { test } from "node:test";
import * as a from "../src/atelier.ts";
import { accepte, atelierPret, facture, MARDI, refuse, rendezVous } from "./outils.ts";

test("temps réel plafonné, pénalités sans TVA", () => {
  const atelier = atelierPret();
  const { id } = accepte(atelier, { minutes: 60 });
  refuse(() => a.facturer(atelier, "acc", id, MARDI), "STATUT_INVALIDE");
  const rdv = rendezVous(atelier, id);
  a.annulerRendezVous(atelier, "acc", rdv.id, `${MARDI}T08:00`);
  rendezVous(atelier, id);
  a.terminerReparation(atelier, "g", id, { date: "2027-05-05", minutes: 31 });
  refuse(() => a.facturer(atelier, "acc", id, MARDI), "DATE_INVALIDE");
  assert.deepEqual(a.facturer(atelier, "acc", id, "2027-05-05"), {
    numero: "F-2027-001", devis: id, client: "c1", date: "2027-05-05",
    mainOeuvre: 4500, totalPieces: 0, remise: 0, penalites: 1500,
    ht: 6000, tva: 900, ttc: 6900, paye: 0, reste: 6900, statut: "emise",
  });
  assert.equal(a.devisDe(atelier, id).statut, "facture");
});

test("numéros par année et dates croissantes", () => {
  const atelier = atelierPret();
  assert.equal(facture(atelier, { date: "2027-05-05" }).numero, "F-2027-001");
  refuse(() => facture(atelier, { date: MARDI }), "DATE_INVALIDE");
  assert.equal(facture(atelier, { date: "2027-05-06" }).numero, "F-2027-002");
  assert.equal(facture(atelier, { date: "2028-05-02" }).numero, "F-2028-001");
});

test("paiements", () => {
  const atelier = atelierPret();
  const { numero, ttc } = facture(atelier);
  assert.equal(ttc, 7200);
  refuse(() => a.payer(atelier, "acc", numero, 0, MARDI), "VALEUR_INVALIDE");
  refuse(() => a.payer(atelier, "acc", numero, 7201, MARDI), "TROP_PAYE");
  refuse(() => a.payer(atelier, "acc", "F-2027-009", 1, MARDI), "INTROUVABLE");
  assert.equal(a.payer(atelier, "acc", numero, 7199, MARDI).statut, "emise");
  const soldee = a.payer(atelier, "acc", numero, 1, MARDI);
  assert.deepEqual([soldee.paye, soldee.reste, soldee.statut], [7200, 0, "payee"]);
});

test("avoir : délai de 60 jours et annulation", () => {
  const atelier = atelierPret();
  const { numero } = facture(atelier);
  a.payer(atelier, "acc", numero, 200, MARDI);
  refuse(() => a.faireAvoir(atelier, "acc", numero, MARDI), "INTERDIT");
  refuse(() => a.faireAvoir(atelier, "g", numero, "2027-05-03"), "DATE_INVALIDE");
  refuse(() => a.faireAvoir(atelier, "g", numero, "2027-07-04"), "DELAI_DEPASSE");
  assert.deepEqual(a.faireAvoir(atelier, "g", numero, "2027-07-03"), {
    numero: "A-2027-001", facture: numero, date: "2027-07-03", ttc: -7200, rembourse: 200,
  });
  const annulee = a.factureDe(atelier, numero);
  assert.deepEqual([annulee.statut, annulee.paye, annulee.reste], ["annulee", 200, 0]);
  refuse(() => a.faireAvoir(atelier, "g", numero, "2027-07-03"), "STATUT_INVALIDE");
  refuse(() => a.payer(atelier, "g", numero, 1, MARDI), "STATUT_INVALIDE");
});

test("export du mois", () => {
  const atelier = atelierPret();
  a.ajouterClient(atelier, "g", { id: "c3", nom: 'Le "Bon"; coin' });
  const { numero } = facture(atelier, { client: "c3" });
  a.faireAvoir(atelier, "g", numero, MARDI);
  const nom = '"Le ""Bon""; coin"';
  assert.equal(
    a.exporterMois(atelier, "g", "2027-05"),
    "numero;date;client;ht;tva;ttc;paye\n" +
      `A-2027-001;${MARDI};${nom};-60,00;-12,00;-72,00;0,00\n` +
      `F-2027-001;${MARDI};${nom};60,00;12,00;72,00;0,00\n` +
      "TOTAL;;;0,00;0,00;0,00;0,00\n",
  );
  assert.equal(
    a.exporterMois(atelier, "g", "2027-06"),
    "numero;date;client;ht;tva;ttc;paye\nTOTAL;;;0,00;0,00;0,00;0,00\n",
  );
  refuse(() => a.exporterMois(atelier, "acc", "2027-05"), "INTERDIT");
});
