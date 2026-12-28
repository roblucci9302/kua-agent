import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accepterDevis,
  ajouterClient,
  ajouterPersonne,
  ajouterPiece,
  aCommander,
  annulerRendezVous,
  creerAtelier,
  creerDevis,
  exporterMois,
  facturer,
  faireAvoir,
  payer,
  prendreRendezVous,
  recevoir,
  refuserDevis,
  rendezVousDe,
  stockDe,
  terminerReparation,
  type Atelier,
} from "../src/atelier.ts";

function erreurDe(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as { code: string }).code;
  }
  throw new Error("aucune erreur levée");
}

function atelierDeBase(): Atelier {
  const a = creerAtelier();
  ajouterPersonne(a, { id: "g", role: "gerant" });
  ajouterPersonne(a, { id: "acc", role: "accueil" });
  ajouterPersonne(a, { id: "rep", role: "reparateur" });
  ajouterClient(a, "acc", { id: "c1", nom: "Dupont; Jean" });
  ajouterPiece(a, "g", { reference: "P1", prix: 1000, quantite: 2, seuil: 1 });
  return a;
}

test("droits et identifiants", () => {
  const a = atelierDeBase();
  assert.equal(erreurDe(() => ajouterPersonne(a, { id: "x", role: "chef" as never })), "ROLE_INCONNU");
  assert.equal(erreurDe(() => ajouterPersonne(a, { id: "g", role: "gerant" })), "DEJA_EXISTANT");
  assert.equal(erreurDe(() => ajouterClient(a, "fantome", { id: "c2", nom: "X" })), "PERSONNE_INCONNUE");
  assert.equal(erreurDe(() => ajouterClient(a, "rep", { id: "c2", nom: "X" })), "INTERDIT");
  assert.equal(erreurDe(() => ajouterClient(a, "acc", { id: "c2", nom: "  " })), "NOM_VIDE");
  assert.equal(erreurDe(() => ajouterPiece(a, "acc", { reference: "P9", prix: 1, quantite: 0, seuil: 0 })), "INTERDIT");
  assert.equal(erreurDe(() => ajouterPiece(a, "g", { reference: "P1", prix: 1, quantite: 0, seuil: 0 })), "DEJA_EXISTANT");
});

test("stock et commandes", () => {
  const a = atelierDeBase();
  assert.deepEqual(stockDe(a, "P1"), { physique: 2, reserve: 0, disponible: 2 });
  recevoir(a, "g", "P1", 3);
  assert.equal(stockDe(a, "P1").physique, 5);
  assert.equal(erreurDe(() => recevoir(a, "g", "P1", 0)), "VALEUR_INVALIDE");
  assert.equal(erreurDe(() => stockDe(a, "ZZ")), "PIECE_INCONNUE");
  assert.deepEqual(aCommander(a), []);
  ajouterPiece(a, "g", { reference: "B2", prix: 50, quantite: 1, seuil: 1 });
  ajouterPiece(a, "g", { reference: "A1", prix: 50, quantite: 0, seuil: 0 });
  assert.deepEqual(aCommander(a), ["A1", "B2"]);
});

test("tarification des devis", () => {
  const a = atelierDeBase();
  assert.equal(erreurDe(() => creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 0 })), "DEVIS_VIDE");
  const d = creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 1, pieces: [{ reference: "P1", quantite: 1 }, { reference: "P1", quantite: 1 }] });
  assert.equal(d.id, "D-1");
  assert.equal(d.mainOeuvre, 3000);
  assert.equal(d.totalPieces, 2000);
  assert.equal(d.ht, 5000);
  assert.equal(d.tva, 1000);
  assert.equal(d.ttc, 6000);
  assert.deepEqual(d.pieces, [{ reference: "P1", quantite: 2 }]);
  assert.equal(erreurDe(() => creerDevis(a, "acc", { client: "c1", appareil: " ", date: "2027-05-01", minutes: 5 })), "APPAREIL_VIDE");
  assert.equal(erreurDe(() => creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 5, pieces: [{ reference: "ZZ", quantite: 1 }] })), "PIECE_INCONNUE");
  assert.equal(creerDevis(a, "rep", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 16 }).id, "D-2");
});

test("parcours complet : devis, rendez-vous, réparation, facture, avoir, export", () => {
  const a = atelierDeBase();
  creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 30, pieces: [{ reference: "P1", quantite: 1 }] });
  accepterDevis(a, "acc", "D-1", "2027-05-02");
  assert.deepEqual(stockDe(a, "P1"), { physique: 2, reserve: 1, disponible: 1 });

  // mardi 4 mai 2027, 14:00 : 30 minutes
  const rdv = prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T14:00" });
  assert.equal(rdv.fin, "2027-05-04T14:30");
  assert.equal(erreurDe(() => prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T16:00" })), "DEJA_PLANIFIE");
  assert.deepEqual(rendezVousDe(a, "rep", "2027-05-04").map((r) => r.id), [rdv.id]);

  terminerReparation(a, "rep", "D-1", { date: "2027-05-04", minutes: 40 });
  assert.deepEqual(stockDe(a, "P1"), { physique: 1, reserve: 0, disponible: 1 });

  const f = facturer(a, "acc", "D-1", "2027-05-04");
  assert.equal(f.numero, "F-2027-001");
  assert.equal(f.mainOeuvre, 3000); // plafonné au devis
  assert.equal(f.ttc, 4800);

  assert.equal(erreurDe(() => payer(a, "acc", "F-2027-001", 4801, "2027-05-05")), "TROP_PAYE");
  payer(a, "acc", "F-2027-001", 1000, "2027-05-05");
  assert.equal(a.factures.get("F-2027-001")?.reste, 3800);
  payer(a, "acc", "F-2027-001", 3800, "2027-05-05");
  assert.equal(a.factures.get("F-2027-001")?.statut, "payee");

  const avoir = faireAvoir(a, "g", "F-2027-001", "2027-05-10");
  assert.equal(avoir.numero, "A-2027-001");
  assert.equal(avoir.ttc, -4800);
  assert.equal(avoir.rembourse, 4800);

  assert.equal(
    exporterMois(a, "g", "2027-05"),
    'numero;date;client;ht;tva;ttc;paye\n' +
      'F-2027-001;2027-05-04;"Dupont; Jean";40,00;8,00;48,00;48,00\n' +
      'A-2027-001;2027-05-10;"Dupont; Jean";-40,00;-8,00;-48,00;-48,00\n' +
      'TOTAL;;;0,00;0,00;0,00;0,00\n',
  );
  assert.equal(exporterMois(a, "g", "2027-06"), "numero;date;client;ht;tva;ttc;paye\nTOTAL;;;0,00;0,00;0,00;0,00\n");
});

test("rendez-vous : horaires, chevauchement, annulation et pénalité", () => {
  const a = atelierDeBase();
  ajouterPersonne(a, { id: "rep2", role: "reparateur" });
  ajouterPersonne(a, { id: "rep3", role: "reparateur" });
  for (const id of ["D-1", "D-2", "D-3"]) {
    creerDevis(a, "acc", { client: "c1", appareil: id, date: "2027-05-01", minutes: 30 });
    accepterDevis(a, "acc", id, "2027-05-01");
  }
  assert.equal(erreurDe(() => prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-03T10:00" })), "FERME");
  assert.equal(erreurDe(() => prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T10:10" })), "HORAIRE_INVALIDE");
  assert.equal(erreurDe(() => prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T11:45" })), "FERME");
  assert.equal(erreurDe(() => prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "acc", debut: "2027-05-04T10:00" })), "PAS_REPARATEUR");

  const r1 = prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T10:00" });
  assert.equal(erreurDe(() => prendreRendezVous(a, "acc", { devis: "D-2", reparateur: "rep", debut: "2027-05-04T10:15" })), "CRENEAU_PRIS");
  prendreRendezVous(a, "acc", { devis: "D-2", reparateur: "rep", debut: "2027-05-04T10:30" }); // enchaîné, sans chevauchement
  prendreRendezVous(a, "acc", { devis: "D-3", reparateur: "rep2", debut: "2027-05-04T10:00" }); // second établi
  assert.equal(erreurDe(() => prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep3", debut: "2027-05-04T10:00" })), "DEJA_PLANIFIE");

  // Annulation : moins de 24 h => pénalité ; le gérant n'en paie jamais.
  assert.equal(erreurDe(() => annulerRendezVous(a, "acc", r1.id, "2027-05-04T10:00")), "TROP_TARD");
  annulerRendezVous(a, "acc", r1.id, "2027-05-03T10:00"); // exactement 24 h : pas de pénalité
  assert.equal(a.devis.get("D-1")?.penalites, 0);
  assert.equal(erreurDe(() => annulerRendezVous(a, "acc", r1.id, "2027-05-03T10:00")), "STATUT_INVALIDE");
  const r4 = prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T10:00" });
  annulerRendezVous(a, "acc", r4.id, "2027-05-03T11:00");
  assert.equal(a.devis.get("D-1")?.penalites, 1500);
  const r5 = prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T10:00" });
  annulerRendezVous(a, "g", r5.id, "2027-05-04T09:00");
  assert.equal(a.devis.get("D-1")?.penalites, 1500);
});

test("acceptation : stock, expiration, refus", () => {
  const a = atelierDeBase();
  creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 30, pieces: [{ reference: "P1", quantite: 3 }] });
  assert.equal(erreurDe(() => accepterDevis(a, "acc", "D-1", "2027-05-02")), "STOCK_INSUFFISANT");
  assert.equal(a.devis.get("D-1")?.statut, "propose");
  assert.equal(stockDe(a, "P1").reserve, 0);
  assert.equal(erreurDe(() => accepterDevis(a, "rep", "D-1", "2027-05-02")), "INTERDIT");
  assert.equal(erreurDe(() => accepterDevis(a, "acc", "D-1", "2027-04-30")), "DATE_INVALIDE");
  assert.equal(erreurDe(() => accepterDevis(a, "acc", "D-9", "2027-05-02")), "INTROUVABLE");
  refuserDevis(a, "acc", "D-1", "2027-06-30");
  assert.equal(erreurDe(() => refuserDevis(a, "acc", "D-1", "2027-06-30")), "STATUT_INVALIDE");

  creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 30 });
  assert.equal(erreurDe(() => accepterDevis(a, "acc", "D-2", "2027-06-01")), "DEVIS_EXPIRE");
  accepterDevis(a, "acc", "D-2", "2027-05-31");
});

test("pénalité et garantie", () => {
  const a = atelierDeBase();
  creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-01", minutes: 30, pieces: [{ reference: "P1", quantite: 1 }] });
  accepterDevis(a, "acc", "D-1", "2027-05-01");
  prendreRendezVous(a, "acc", { devis: "D-1", reparateur: "rep", debut: "2027-05-04T14:00" });
  terminerReparation(a, "rep", "D-1", { date: "2027-05-04", minutes: 30 });
  facturer(a, "acc", "D-1", "2027-05-04");
  payer(a, "acc", "F-2027-001", 4800, "2027-05-05");

  assert.equal(erreurDe(() => creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-05-10", minutes: 30, garantie: "F-2027-009" })), "GARANTIE_REFUSEE");
  assert.equal(erreurDe(() => creerDevis(a, "acc", { client: "c1", appareil: "Grille-pain", date: "2027-05-10", minutes: 30, garantie: "F-2027-001" })), "GARANTIE_REFUSEE");
  assert.equal(erreurDe(() => creerDevis(a, "acc", { client: "c1", appareil: "Four", date: "2027-09-01", minutes: 30, garantie: "F-2027-001" })), "GARANTIE_REFUSEE");

  const g = creerDevis(a, "acc", {
    client: "c1",
    appareil: "Four",
    date: "2027-05-10",
    minutes: 60,
    pieces: [{ reference: "P1", quantite: 2 }],
    garantie: "F-2027-001",
  });
  assert.equal(g.mainOeuvre, 0);
  assert.equal(g.totalPieces, 1000); // une pièce offerte, une facturée
  assert.equal(erreurDe(() => accepterDevis(a, "acc", g.id, "2027-05-19")), "DEVIS_EXPIRE");
});
