import assert from "node:assert/strict";
import { test } from "node:test";
import * as a from "../src/atelier.ts";
import { atelierPret, refuse } from "./outils.ts";

test("rôles, identifiants et droits d'abord", () => {
  const atelier = atelierPret();
  refuse(() => a.ajouterPersonne(atelier, { id: "x", role: "chef" }), "ROLE_INCONNU");
  refuse(() => a.ajouterPersonne(atelier, { id: "g", role: "accueil" }), "DEJA_EXISTANT");
  refuse(() => a.recevoir(atelier, "inconnu", "rien", 0), "PERSONNE_INCONNUE");
  refuse(() => a.recevoir(atelier, "acc", "rien", 0), "INTERDIT");
  refuse(() => a.changerPrix(atelier, "r1", "joint", 1), "INTERDIT");
  refuse(() => a.ajouterClient(atelier, "r1", { id: "c9", nom: "" }), "INTERDIT");
});

test("clients : doublon et nom vide", () => {
  const atelier = atelierPret();
  refuse(() => a.ajouterClient(atelier, "g", { id: "c1", nom: "Autre" }), "DEJA_EXISTANT");
  refuse(() => a.ajouterClient(atelier, "g", { id: "c3", nom: "  " }), "NOM_VIDE");
});

test("pièces : bornes des valeurs", () => {
  const atelier = atelierPret();
  const piece = { reference: "vis", prix: 1, quantite: 0, seuil: 0 };
  refuse(() => a.ajouterPiece(atelier, "g", { ...piece, prix: 0 }), "VALEUR_INVALIDE");
  refuse(() => a.ajouterPiece(atelier, "g", { ...piece, quantite: -1 }), "VALEUR_INVALIDE");
  refuse(() => a.ajouterPiece(atelier, "g", { ...piece, seuil: 0.5 }), "VALEUR_INVALIDE");
  a.ajouterPiece(atelier, "g", piece);
  refuse(() => a.ajouterPiece(atelier, "g", piece), "DEJA_EXISTANT");
  refuse(() => a.changerPrix(atelier, "g", "vis", 0), "VALEUR_INVALIDE");
  refuse(() => a.recevoir(atelier, "g", "vis", 0), "VALEUR_INVALIDE");
  refuse(() => a.stockDe(atelier, "rien"), "PIECE_INCONNUE");
  a.recevoir(atelier, "g", "vis", 1);
  assert.deepEqual(a.stockDe(atelier, "vis"), { physique: 1, reserve: 0, disponible: 1 });
});

test("à commander : au seuil oui, au-dessus non, trié", () => {
  const atelier = atelierPret();
  a.ajouterPiece(atelier, "g", { reference: "zed", prix: 1, quantite: 2, seuil: 2 });
  a.ajouterPiece(atelier, "g", { reference: "axe", prix: 1, quantite: 3, seuil: 2 });
  assert.deepEqual(a.aCommander(atelier), ["zed"]);
  a.ajouterPiece(atelier, "g", { reference: "bague", prix: 1, quantite: 0, seuil: 0 });
  assert.deepEqual(a.aCommander(atelier), ["bague", "zed"]);
});
