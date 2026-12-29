import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ajouterClient,
  ajouterPersonne,
  ajouterPiece,
  aCommander,
  changerPrix,
  creerAtelier,
  recevoir,
  stockDe,
} from "../src/atelier.ts";
import { atelierDeBase, codeDe } from "./outils.ts";

test("un rôle inconnu ou un identifiant déjà pris est refusé", () => {
  const atelier = creerAtelier();
  assert.equal(codeDe(() => ajouterPersonne(atelier, { id: "x", role: "patron" })), "ROLE_INCONNU");
  ajouterPersonne(atelier, { id: "x", role: "gerant" });
  assert.equal(codeDe(() => ajouterPersonne(atelier, { id: "x", role: "accueil" })), "DEJA_EXISTANT");
});

test("un par inconnu est refusé avant le contrôle de rôle", () => {
  const atelier = atelierDeBase();
  assert.equal(codeDe(() => ajouterPiece(atelier, "inconnu", { reference: "P9", prix: 1, quantite: 0, seuil: 0 })), "PERSONNE_INCONNUE");
  assert.equal(codeDe(() => ajouterPiece(atelier, "a", { reference: "P9", prix: 0, quantite: 0, seuil: 0 })), "INTERDIT");
});

test("ajouter un client : identifiant unique, nom non vide", () => {
  const atelier = atelierDeBase();
  assert.equal(codeDe(() => ajouterClient(atelier, "a", { id: "c1", nom: "Autre" })), "DEJA_EXISTANT");
  assert.equal(codeDe(() => ajouterClient(atelier, "a", { id: "c2", nom: "   " })), "NOM_VIDE");
  assert.equal(codeDe(() => ajouterClient(atelier, "r1", { id: "c3", nom: "Martin" })), "INTERDIT");
});

test("valeurs de pièce : prix d'au moins 1, quantité et seuil d'au moins 0", () => {
  const atelier = atelierDeBase();
  assert.equal(codeDe(() => ajouterPiece(atelier, "g", { reference: "P3", prix: 0, quantite: 0, seuil: 0 })), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => ajouterPiece(atelier, "g", { reference: "P3", prix: 1, quantite: -1, seuil: 0 })), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => ajouterPiece(atelier, "g", { reference: "P3", prix: 1, quantite: 0, seuil: 1.5 })), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => ajouterPiece(atelier, "g", { reference: "P1", prix: 5, quantite: 0, seuil: 0 })), "DEJA_EXISTANT");
});

test("changerPrix et recevoir : rôle, référence et valeurs", () => {
  const atelier = atelierDeBase();
  assert.equal(codeDe(() => changerPrix(atelier, "a", "P1", 900)), "INTERDIT");
  assert.equal(codeDe(() => changerPrix(atelier, "g", "P9", 900)), "PIECE_INCONNUE");
  assert.equal(codeDe(() => changerPrix(atelier, "g", "P1", 0)), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => recevoir(atelier, "g", "P2", 0)), "VALEUR_INVALIDE");
  assert.equal(codeDe(() => recevoir(atelier, "g", "P9", 1)), "PIECE_INCONNUE");
  recevoir(atelier, "g", "P2", 5);
  assert.deepEqual(stockDe(atelier, "P2"), { physique: 15, reserve: 0, disponible: 15 });
});

test("stockDe rend physique, réservé et disponible ; aCommander suit le seuil", () => {
  const atelier = atelierDeBase();
  ajouterPiece(atelier, "g", { reference: "P3", prix: 10, quantite: 4, seuil: 4 });
  ajouterPiece(atelier, "g", { reference: "P0", prix: 10, quantite: 1, seuil: 3 });
  assert.equal(codeDe(() => stockDe(atelier, "P9")), "PIECE_INCONNUE");
  assert.deepEqual(aCommander(atelier), ["P0", "P3"]);
});
