import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accepterDevis,
  creerDevis,
  facturer,
  faireAvoir,
  factureDe,
  payer,
  prendreRendezVous,
  terminerReparation,
} from "../src/atelier.ts";
import { atelierDeBase, codeDe, reparer } from "./outils.ts";

test("facture : main-d'oeuvre réelle, pièces du devis, TVA hors pénalités", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 60, pieces: [{ reference: "P1", quantite: 2 }] });
  accepterDevis(atelier, "a", devis.id, "2027-05-03");
  prendreRendezVous(atelier, "a", { devis: devis.id, reparateur: "r1", debut: "2027-05-04T09:00" });
  terminerReparation(atelier, "r1", devis.id, { date: "2027-05-04", minutes: 40 });
  assert.equal(codeDe(() => facturer(atelier, "a", devis.id, "2027-05-03")), "DATE_INVALIDE");
  const facture = facturer(atelier, "a", devis.id, "2027-05-04");
  assert.deepEqual(facture, {
    numero: "F-2027-001",
    devis: devis.id,
    client: "c1",
    date: "2027-05-04",
    mainOeuvre: 4500,
    totalPieces: 2000,
    remise: 0,
    penalites: 0,
    ht: 6500,
    tva: 1300,
    ttc: 7800,
    paye: 0,
    reste: 7800,
    statut: "emise",
  });
  assert.equal(devis.statut, "facture");
  assert.equal(codeDe(() => facturer(atelier, "a", devis.id, "2027-05-04")), "STATUT_INVALIDE");
});

test("facture : main-d'oeuvre plafonnée au devis", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 30, pieces: [] });
  accepterDevis(atelier, "a", devis.id, "2027-05-03");
  prendreRendezVous(atelier, "a", { devis: devis.id, reparateur: "r1", debut: "2027-05-04T09:00" });
  terminerReparation(atelier, "r1", devis.id, { date: "2027-05-04", minutes: 90 });
  assert.equal(facturer(atelier, "a", devis.id, "2027-05-04").mainOeuvre, 3000);
});

test("paiements en plusieurs fois ; trop payé refusé ; numéros sans trou", () => {
  const atelier = atelierDeBase();
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-05-03", minutes: 60, pieces: [] });
  accepterDevis(atelier, "a", devis.id, "2027-05-03");
  prendreRendezVous(atelier, "a", { devis: devis.id, reparateur: "r1", debut: "2027-05-04T09:00" });
  terminerReparation(atelier, "r1", devis.id, { date: "2027-05-04", minutes: 60 });
  const facture = facturer(atelier, "a", devis.id, "2027-05-04");
  assert.equal(codeDe(() => payer(atelier, "a", facture.numero, 0, "2027-05-04")), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => payer(atelier, "a", facture.numero, facture.ttc + 1, "2027-05-04")), "TROP_PAYE");
  assert.equal(codeDe(() => payer(atelier, "a", "F-2027-999", 1, "2027-05-04")), "INTROUVABLE");
  payer(atelier, "a", facture.numero, 5000, "2027-05-04");
  assert.deepEqual([facture.paye, facture.reste, facture.statut], [5000, 2200, "emise"]);
  payer(atelier, "a", facture.numero, 2200, "2027-05-05");
  assert.deepEqual([facture.paye, facture.reste, facture.statut], [7200, 0, "payee"]);
  assert.equal(factureDe(atelier, "F-2027-001"), facture);
});

test("remise de 10 % pour un client ayant au moins trois factures payées", () => {
  const atelier = atelierDeBase();
  for (const jour of ["2027-06-01", "2027-06-08", "2027-06-15"]) {
    reparer(atelier, { client: "c1", minutes: 60, pieces: [], jour });
  }
  const devis = creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-06-22", minutes: 60, pieces: [] });
  assert.equal(devis.remise, 600);
  assert.equal(devis.ht, 5400);
  assert.equal(devis.ttc, 6480);
});

test("garantie : pièces de la facture offertes dans la limite, surplus facturé, main-d'oeuvre nulle", () => {
  const atelier = atelierDeBase();
  const origine = reparer(atelier, { client: "c1", minutes: 60, pieces: [{ reference: "P1", quantite: 2 }], jour: "2027-06-01" });
  const devis = creerDevis(atelier, "a", {
    client: "c1",
    appareil: "Four",
    date: "2027-06-20",
    minutes: 60,
    pieces: [{ reference: "P1", quantite: 3 }],
    garantie: origine.numero,
  });
  assert.deepEqual([devis.mainOeuvre, devis.remise, devis.totalPieces, devis.ht, devis.tva, devis.ttc], [0, 0, 1000, 1000, 200, 1200]);
  assert.equal(devis.garantie, origine.numero);
});

test("garantie refusée : autre appareil, autre client, délai, facture non payée", () => {
  const atelier = atelierDeBase();
  const origine = reparer(atelier, { client: "c1", minutes: 60, pieces: [], jour: "2027-06-01" });
  const demande = (date: string, appareil = "Four", numero = origine.numero) => ({
    client: "c1", appareil, date, minutes: 60, pieces: [], garantie: numero,
  });
  assert.equal(codeDe(() => creerDevis(atelier, "a", demande("2027-06-20", "Lave-linge"))), "GARANTIE_REFUSEE");
  assert.equal(codeDe(() => creerDevis(atelier, "a", demande("2027-09-01"))), "GARANTIE_REFUSEE");
  assert.equal(codeDe(() => creerDevis(atelier, "a", demande("2027-05-31"))), "GARANTIE_REFUSEE");
  assert.equal(codeDe(() => creerDevis(atelier, "a", demande("2027-06-20", "Four", "F-2027-042"))), "GARANTIE_REFUSEE");
  assert.equal(creerDevis(atelier, "a", demande("2027-08-30")).garantie, origine.numero);
});

test("garantie : validité du devis de 7 jours", () => {
  const atelier = atelierDeBase();
  const origine = reparer(atelier, { client: "c1", minutes: 60, pieces: [], jour: "2027-06-01" });
  creerDevis(atelier, "a", { client: "c1", appareil: "Four", date: "2027-06-20", minutes: 60, pieces: [], garantie: origine.numero });
  assert.equal(codeDe(() => accepterDevis(atelier, "a", "D-2", "2027-06-28")), "DEVIS_EXPIRE");
  assert.equal(accepterDevis(atelier, "a", "D-2", "2027-06-27").statut, "accepte");
});

test("avoir : facture annulée, numéro A-2027-001, délai de 60 jours", () => {
  const atelier = atelierDeBase();
  const facture = reparer(atelier, { client: "c1", minutes: 60, pieces: [], jour: "2027-05-04" });
  assert.equal(codeDe(() => faireAvoir(atelier, "a", facture.numero, "2027-05-10")), "INTERDIT");
  assert.equal(codeDe(() => faireAvoir(atelier, "g", "F-2027-999", "2027-05-10")), "INTROUVABLE");
  assert.equal(codeDe(() => faireAvoir(atelier, "g", facture.numero, "2027-05-03")), "DATE_INVALIDE");
  assert.equal(codeDe(() => faireAvoir(atelier, "g", facture.numero, "2027-07-04")), "DELAI_DEPASSE");
  const avoir = faireAvoir(atelier, "g", facture.numero, "2027-07-03");
  assert.deepEqual(avoir, { numero: "A-2027-001", facture: "F-2027-001", date: "2027-07-03", ttc: -facture.ttc, rembourse: facture.ttc });
  assert.deepEqual([facture.statut, facture.reste, facture.paye], ["annulee", 0, facture.ttc]);
  assert.equal(codeDe(() => faireAvoir(atelier, "g", facture.numero, "2027-07-03")), "STATUT_INVALIDE");
  assert.equal(codeDe(() => payer(atelier, "a", facture.numero, 1, "2027-07-03")), "STATUT_INVALIDE");
});
