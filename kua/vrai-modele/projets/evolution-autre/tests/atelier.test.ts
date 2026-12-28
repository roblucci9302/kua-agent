import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as a from "../src/atelier.ts";
import type { Atelier, LignePiece } from "../src/atelier.ts";

// 2027-05-04 est un mardi, 2027-05-08 un samedi.
const MARDI = "2027-05-04";

function atelier(): Atelier {
  const at = a.creerAtelier();
  a.ajouterPersonne(at, { id: "g", role: "gerant" });
  a.ajouterPersonne(at, { id: "acc", role: "accueil" });
  for (const id of ["r1", "r2", "r3"]) a.ajouterPersonne(at, { id, role: "reparateur" });
  a.ajouterClient(at, "acc", { id: "c", nom: "Ana" });
  a.ajouterPiece(at, "g", { reference: "P", prix: 1000, quantite: 20, seuil: 2 });
  return at;
}

function devis(at: Atelier, minutes = 60, pieces: LignePiece[] = [], extra: { date?: string; garantie?: string } = {}) {
  return a.creerDevis(at, "acc", { client: "c", appareil: "grille-pain", date: MARDI, minutes, pieces, ...extra });
}

function accepte(at: Atelier, minutes = 60, pieces: LignePiece[] = []) {
  return a.accepterDevis(at, "g", devis(at, minutes, pieces).id, MARDI);
}

function rdv(at: Atelier, id: string, reparateur = "r1", debut = `${MARDI}T09:00`) {
  return a.prendreRendezVous(at, "acc", { devis: id, reparateur, debut });
}

/** Mène une réparation jusqu'à la facture. */
function facture(at: Atelier, minutes = 60, pieces: LignePiece[] = [], date = MARDI) {
  const d = accepte(at, minutes, pieces);
  rdv(at, d.id);
  a.terminerReparation(at, "r1", d.id, { date, minutes });
  return a.facturer(at, "acc", d.id, date);
}

function refuse(action: () => unknown, code: string) {
  assert.throws(action, { code });
}

describe("droits, clients et pièces", () => {
  test("rôles et identifiants", () => {
    const at = atelier();
    refuse(() => a.ajouterPersonne(at, { id: "x", role: "chef" as never }), "ROLE_INCONNU");
    refuse(() => a.ajouterPersonne(at, { id: "g", role: "accueil" }), "DEJA_EXISTANT");
    refuse(() => a.changerPrix(at, "x", "?", -1), "PERSONNE_INCONNUE");
    refuse(() => a.changerPrix(at, "acc", "?", -1), "INTERDIT");
    refuse(() => a.ajouterClient(at, "r1", { id: "c", nom: "" }), "INTERDIT");
  });

  test("validation des clients et des pièces", () => {
    const at = atelier();
    refuse(() => a.ajouterClient(at, "g", { id: "c", nom: "B" }), "DEJA_EXISTANT");
    refuse(() => a.ajouterClient(at, "g", { id: "d", nom: "  " }), "NOM_VIDE");
    refuse(() => a.ajouterPiece(at, "g", { reference: "Q", prix: 0, quantite: 0, seuil: 0 }), "VALEUR_INVALIDE");
    refuse(() => a.recevoir(at, "g", "P", 1.5), "VALEUR_INVALIDE");
    refuse(() => a.stockDe(at, "?"), "PIECE_INCONNUE");
  });

  test("à commander : disponible au seuil ou dessous, trié", () => {
    const at = atelier();
    a.ajouterPiece(at, "g", { reference: "B", prix: 1, quantite: 0, seuil: 0 });
    assert.deepEqual(a.aCommander(at), ["B"]);
    accepte(at, 0, [{ reference: "P", quantite: 18 }]);
    assert.deepEqual(a.aCommander(at), ["B", "P"]);
  });
});

describe("devis", () => {
  test("montants, tranches et regroupement des lignes", () => {
    const at = atelier();
    const d = devis(at, 1, [{ reference: "P", quantite: 1 }, { reference: "P", quantite: 2 }]);
    assert.deepEqual(d.pieces, [{ reference: "P", quantite: 3 }]);
    assert.deepEqual([d.mainOeuvre, d.totalPieces, d.ht, d.tva, d.ttc], [3000, 3000, 6000, 1200, 7200]);
    assert.equal(devis(at, 31).mainOeuvre, 4500);
  });

  test("un refus ne prend pas de numéro", () => {
    const at = atelier();
    refuse(() => devis(at, 0), "DEVIS_VIDE");
    refuse(() => devis(at, -1), "VALEUR_INVALIDE");
    assert.equal(devis(at).id, "D-1");
  });

  test("validité de 30 jours, refus possible ensuite", () => {
    const at = atelier();
    refuse(() => a.accepterDevis(at, "acc", devis(at).id, "2027-05-03"), "DATE_INVALIDE");
    assert.equal(a.accepterDevis(at, "acc", "D-1", "2027-06-03").statut, "accepte");
    const d = devis(at);
    refuse(() => a.accepterDevis(at, "acc", d.id, "2027-06-04"), "DEVIS_EXPIRE");
    assert.equal(a.refuserDevis(at, "acc", d.id, "2027-07-01").statut, "refuse");
  });

  test("stock insuffisant : rien n'est réservé", () => {
    const at = atelier();
    a.ajouterPiece(at, "g", { reference: "Q", prix: 1, quantite: 0, seuil: 0 });
    const d = devis(at, 0, [{ reference: "P", quantite: 1 }, { reference: "Q", quantite: 1 }]);
    refuse(() => a.accepterDevis(at, "acc", d.id, MARDI), "STOCK_INSUFFISANT");
    assert.equal(a.stockDe(at, "P").reserve, 0);
  });

  test("au-delà de 300 euros, le gérant seul accepte", () => {
    const at = atelier();
    const d = devis(at, 300);
    refuse(() => a.accepterDevis(at, "acc", d.id, "2027-01-01"), "INTERDIT");
    assert.equal(a.accepterDevis(at, "g", d.id, MARDI).statut, "accepte");
  });
});

describe("rendez-vous", () => {
  test("horaires et ouverture", () => {
    const at = atelier();
    const d = accepte(at);
    refuse(() => rdv(at, d.id, "r1", `${MARDI}T09:10`), "HORAIRE_INVALIDE");
    refuse(() => rdv(at, d.id, "r1", `${MARDI}T11:15`), "FERME");
    refuse(() => rdv(at, d.id, "r1", "2027-05-03T09:00"), "FERME");
    refuse(() => rdv(at, d.id, "r1", "2027-05-08T14:00"), "FERME");
    assert.equal(rdv(at, d.id, "r1", `${MARDI}T17:00`).fin, `${MARDI}T18:00`);
    refuse(() => rdv(at, d.id, "r2"), "DEJA_PLANIFIE");
  });

  test("réparateur et établis", () => {
    const at = atelier();
    const [d1, d2, d3] = [accepte(at), accepte(at), accepte(at)];
    rdv(at, d1.id);
    refuse(() => rdv(at, d2.id, "r1", `${MARDI}T09:45`), "CRENEAU_PRIS");
    rdv(at, d2.id, "r2");
    refuse(() => rdv(at, d3.id, "r3", `${MARDI}T09:45`), "PAS_D_ETABLI");
    rdv(at, d3.id, "r3", `${MARDI}T10:00`);
  });

  test("deux rendez-vous successifs n'occupent qu'un établi", () => {
    const at = atelier();
    const [d1, d2, long] = [accepte(at), accepte(at), accepte(at, 120)];
    rdv(at, d1.id);
    rdv(at, d2.id, "r2", `${MARDI}T10:00`);
    assert.equal(rdv(at, long.id, "r3").statut, "confirme");
  });

  test("pénalités d'annulation", () => {
    const at = atelier();
    const d = accepte(at);
    a.annulerRendezVous(at, "acc", rdv(at, d.id).id, "2027-05-03T09:00");
    assert.equal(a.devisDe(at, d.id).penalites, 0);
    a.annulerRendezVous(at, "acc", rdv(at, d.id).id, "2027-05-03T09:01");
    a.annulerRendezVous(at, "g", rdv(at, d.id).id, `${MARDI}T08:00`);
    assert.equal(a.devisDe(at, d.id).penalites, 1500);
    refuse(() => a.annulerRendezVous(at, "acc", rdv(at, d.id).id, `${MARDI}T09:00`), "TROP_TARD");
    assert.equal(a.rendezVousDe(at, "r1", MARDI).length, 1);
  });
});

describe("réparation, factures et avoirs", () => {
  test("droits et conditions de la fin de réparation", () => {
    const at = atelier();
    const d = accepte(at, 0, [{ reference: "P", quantite: 2 }]);
    refuse(() => a.terminerReparation(at, "r1", d.id, { date: MARDI, minutes: 0 }), "PAS_PLANIFIE");
    rdv(at, d.id);
    refuse(() => a.terminerReparation(at, "r2", d.id, { date: MARDI, minutes: 0 }), "INTERDIT");
    refuse(() => a.terminerReparation(at, "r1", d.id, { date: "2027-05-03", minutes: 0 }), "DATE_INVALIDE");
    a.terminerReparation(at, "r1", d.id, { date: MARDI, minutes: 0 });
    assert.deepEqual(a.stockDe(at, "P"), { physique: 18, reserve: 0, disponible: 18 });
  });

  test("facture plafonnée au devis, pénalités sans TVA", () => {
    const at = atelier();
    const d = accepte(at);
    a.annulerRendezVous(at, "acc", rdv(at, d.id).id, `${MARDI}T08:00`);
    rdv(at, d.id);
    a.terminerReparation(at, "g", d.id, { date: MARDI, minutes: 500 });
    const f = a.facturer(at, "acc", d.id, MARDI);
    assert.equal(f.numero, "F-2027-001");
    assert.deepEqual([f.mainOeuvre, f.penalites, f.ht, f.tva, f.ttc], [6000, 1500, 7500, 1200, 8700]);
  });

  test("paiements", () => {
    const at = atelier();
    const f = facture(at);
    refuse(() => a.payer(at, "acc", f.numero, 0, MARDI), "VALEUR_INVALIDE");
    refuse(() => a.payer(at, "acc", f.numero, f.ttc + 1, MARDI), "TROP_PAYE");
    assert.equal(a.payer(at, "acc", f.numero, 100, MARDI).statut, "emise");
    assert.equal(a.payer(at, "acc", f.numero, f.ttc - 100, MARDI).statut, "payee");
  });

  test("remise de fidélité après trois factures payées", () => {
    const at = atelier();
    for (let i = 0; i < 3; i++) {
      const f = facture(at);
      a.payer(at, "acc", f.numero, f.ttc, MARDI);
    }
    assert.equal(devis(at).remise, 600);
  });

  test("garantie", () => {
    const at = atelier();
    const f = facture(at, 60, [{ reference: "P", quantite: 1 }]);
    const sous = { garantie: f.numero };
    refuse(() => devis(at, 60, [], sous), "GARANTIE_REFUSEE");
    a.payer(at, "acc", f.numero, f.ttc, MARDI);
    refuse(() => devis(at, 60, [], { ...sous, date: "2027-08-03" }), "GARANTIE_REFUSEE");
    const d = devis(at, 60, [{ reference: "P", quantite: 3 }], { ...sous, date: "2027-08-02" });
    assert.deepEqual([d.mainOeuvre, d.totalPieces], [0, 2000]);
    refuse(() => a.accepterDevis(at, "acc", d.id, "2027-08-10"), "DEVIS_EXPIRE");
  });

  test("avoir et export du mois", () => {
    const at = atelier();
    a.ajouterClient(at, "g", { id: "c2", nom: 'Bo "B"; fils' });
    const f = facture(at);
    a.payer(at, "acc", f.numero, 1000, MARDI);
    refuse(() => a.faireAvoir(at, "g", f.numero, "2027-07-04"), "DELAI_DEPASSE");
    const avoir = a.faireAvoir(at, "g", f.numero, "2027-05-05");
    assert.deepEqual(avoir, { numero: "A-2027-001", facture: f.numero, date: "2027-05-05", ttc: -7200, rembourse: 1000 });
    assert.equal(a.factureDe(at, f.numero).reste, 0);
    refuse(() => a.faireAvoir(at, "g", f.numero, "2027-05-05"), "STATUT_INVALIDE");
    assert.equal(
      a.exporterMois(at, "g", "2027-05"),
      "numero;date;client;ht;tva;ttc;paye\n" +
        "F-2027-001;2027-05-04;Ana;60,00;12,00;72,00;10,00\n" +
        "A-2027-001;2027-05-05;Ana;-60,00;-12,00;-72,00;-10,00\n" +
        "TOTAL;;;0,00;0,00;0,00;0,00\n",
    );
    assert.equal(a.exporterMois(at, "g", "2027-06"), "numero;date;client;ht;tva;ttc;paye\nTOTAL;;;0,00;0,00;0,00;0,00\n");
  });

  test("nom de client échappé dans l'export", () => {
    const at = atelier();
    a.ajouterClient(at, "g", { id: "c2", nom: 'Bo "B"; fils' });
    const d = a.creerDevis(at, "r1", { client: "c2", appareil: "four", date: MARDI, minutes: 30, pieces: [] });
    a.accepterDevis(at, "acc", d.id, MARDI);
    rdv(at, d.id);
    a.terminerReparation(at, "r1", d.id, { date: MARDI, minutes: 30 });
    a.facturer(at, "acc", d.id, MARDI);
    assert.match(a.exporterMois(at, "g", "2027-05"), /;"Bo ""B""; fils";/);
  });
});
