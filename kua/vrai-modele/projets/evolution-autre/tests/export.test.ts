import { test } from "node:test";
import assert from "node:assert/strict";
import { ajouterClient, exporterMois, faireAvoir } from "../src/atelier.ts";
import { arrondi, euros } from "../src/argent.ts";
import { atelierDeBase, codeDe, reparer } from "./outils.ts";

test("euros : virgule, deux décimales, signe", () => {
  assert.equal(euros(0), "0,00");
  assert.equal(euros(5), "0,05");
  assert.equal(euros(7200), "72,00");
  assert.equal(euros(-7200), "-72,00");
  assert.equal(euros(-5), "-0,05");
});

test("arrondi : le demi vers le haut", () => {
  assert.equal(arrondi(4, 10), 0);
  assert.equal(arrondi(5, 10), 1);
  assert.equal(arrondi(6, 10), 1);
});

test("export d'un mois : facture, avoir, total", () => {
  const atelier = atelierDeBase();
  const facture = reparer(atelier, { client: "c1", minutes: 60, pieces: [{ reference: "P2", quantite: 2 }], jour: "2027-05-04" });
  faireAvoir(atelier, "g", facture.numero, "2027-05-10");
  assert.equal(
    exporterMois(atelier, "g", "2027-05"),
    [
      "numero;date;client;ht;tva;ttc;paye",
      "F-2027-001;2027-05-04;Dupont;65,00;13,00;78,00;78,00",
      "A-2027-001;2027-05-10;Dupont;-65,00;-13,00;-78,00;-78,00",
      "TOTAL;;;0,00;0,00;0,00;0,00",
      "",
    ].join("\n"),
  );
});

test("export : mois vide, droits, nom de client échappé, tri", () => {
  const atelier = atelierDeBase();
  assert.equal(exporterMois(atelier, "g", "2027-01"), "numero;date;client;ht;tva;ttc;paye\nTOTAL;;;0,00;0,00;0,00;0,00\n");
  assert.equal(codeDe(() => exporterMois(atelier, "a", "2027-01")), "INTERDIT");
  ajouterClient(atelier, "a", { id: "c2", nom: 'Martin; "Jr"' });
  reparer(atelier, { client: "c1", minutes: 60, pieces: [], jour: "2027-05-04" });
  reparer(atelier, { client: "c2", minutes: 60, pieces: [], jour: "2027-05-11" });
  const lignes = exporterMois(atelier, "g", "2027-05").split("\n");
  assert.equal(lignes[1], "F-2027-001;2027-05-04;Dupont;60,00;12,00;72,00;72,00");
  assert.equal(lignes[2], 'F-2027-002;2027-05-11;"Martin; ""Jr""";60,00;12,00;72,00;72,00');
  assert.equal(lignes[3], "TOTAL;;;120,00;24,00;144,00;144,00");
});
