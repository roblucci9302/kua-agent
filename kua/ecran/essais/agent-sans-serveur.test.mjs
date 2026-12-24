// Le serveur absent à l'ouverture (M4b-2) : la vraie passerelle est coupée avant que Kua ne puisse être lancé, puis le
// jugement du parcours agent-sans-serveur est éprouvé sur des relevés écrits à la main. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/agent-sans-serveur.test.mjs
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { DELAI_GARDE_MS, MODES_REFUS } from "../verifier-ecran.mjs";

const MODE = "agent-sans-serveur";
const racines = [];
const arrets = [];
after(async () => {
  for (const arreter of arrets) await arreter();
  racines.forEach((r) => rmSync(r, { recursive: true, force: true }));
});
const juger = (lignes) => {
  const ecrire = mock.method(console, "log", () => {});
  try { return lignes().every(Boolean); } finally { ecrire.mock.restore(); }
};

test("la passerelle est coupée avant le lancement de Kua ; revenue, elle répond à la même adresse, au même jeton", async () => {
  const espace = banc.preparerEspace(null, null);
  const etat = {};
  racines.push(espace.racine);
  arrets.push(() => banc.arreterServeurs(etat));
  const env = await banc.preparerMoteur(espace, etat, banc.MODES_AGENT[MODE].moteur);
  const lire = (jeton) => fetch(`${env.KUA_PASSERELLE_URL}/v1/modeles`, { headers: { authorization: `Bearer ${jeton}` } });

  await assert.rejects(lire("aucun"));
  // Kua n'a que l'adresse : serveur revenu, il se connecte, puis le retrouve coupé ou revenu au même jeton.
  assert.deepEqual(Object.keys(env).filter((nom) => /^KUA_/.test(nom)), ["KUA_PASSERELLE_URL"]);
  await etat.relais.ouvrir();
  const jeton = await banc.obtenirJeton(espace, "essai@exemple.test");
  await etat.relais.fermer();
  await assert.rejects(lire(jeton));
  await etat.relais.ouvrir();
  assert.equal((await lire(jeton)).status, 200);
  // Les gestes de connexion portent une `action` : la seule autre fin est cette lecture.
  assert.equal(banc.lireJournalPasserelle(espace).filter((e) => e.evenement === "fin" && !e.action).length, 1, "le journal repart de zéro");
});

test("le parcours joue deux passages, chacun sur une application neuve, et finit avant le délai de garde", () => {
  assert.ok(banc.MODES.includes(MODE));
  assert.ok(MODES_REFUS.includes(MODE));
  assert.deepEqual(banc.MODES_AGENT[MODE].passages, ["seule", "reessayer"]);
  // Le banc doit avoir le temps d'arrêter Kua et ses serveurs après son propre délai.
  for (const [nom, { delaiMs }] of Object.entries(banc.MODES_AGENT)) assert.ok(delaiMs + 30_000 <= DELAI_GARDE_MS, nom);
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/passerelle.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.filter((e) => e.mode === MODE).map((e) => e.refus), [true]);
});

test("moteur : vert seulement si c'est le même processus, seul, du début à la fin", () => {
  const verdict = (avant, apres) => juger(() => banc.lignesMemeMoteur(avant, apres));
  assert.equal(verdict([412], [412]), true);
  assert.equal(verdict([412], [530]), false, "relancé");
  assert.equal(verdict([412], [412, 530]), false, "un second moteur");
  assert.equal(verdict([], []), false, "aucun moteur vu");
  assert.equal(verdict([412], []), false, "moteur arrêté");
});

test("demande gardée : vert seulement si elle est partie une fois, réussie ou non", () => {
  const demande = (modele, ecart = {}) => ({ evenement: "fin", fournisseur: "qwen", modele, compte: "banc", statut: 200, ...ecart });
  const aOutils = { outils: ["bash"], corps: { messages: [] } };
  const titre = { outils: [], corps: { messages: [] } };
  const verdict = (passerelle, faux) => juger(() => banc.lignesUnSeulDepart(passerelle, faux));
  assert.equal(verdict([demande("qwen4-max")], [aOutils]), true);
  assert.equal(verdict([demande("qwen3.8-flash"), demande("qwen4-max")], [titre, aOutils]), true, "le titre part à part");
  assert.equal(verdict([demande("qwen4-max"), demande("qwen4-max")], [aOutils, aOutils]), false, "partie deux fois");
  assert.equal(verdict([demande("qwen4-max", { evenement: "refus", statut: 429 }), demande("qwen4-max")], [aOutils]), false, "une première refusée");
  assert.equal(verdict([demande("qwen4-max")], [aOutils, aOutils]), false, "une seconde à côté de la passerelle");
  assert.equal(verdict([], []), false, "jamais partie");
});

test("Réessayer : vert seulement si la liste a été relue par le clic, avant toute redemande automatique", () => {
  // Dernière redemande automatique à 10 000, la suivante à 20 000 ; passerelle relancée à 13 000, clic à 14 000.
  const bon = { relance: 13_000, clic: 14_000, demandes: [0, 4_000, 10_000, 14_050], lecture: 14_300 };
  const verdict = (ecart) => juger(() => banc.lignesClicRepare({ ...bon, ...ecart }));
  assert.equal(verdict({}), true);
  for (const [nom, ecart] of Object.entries({
    "le clic n'envoie rien, la redemande automatique répare": { demandes: [0, 10_000, 20_000], lecture: 20_300 },
    "la redemande automatique passe avant le clic": { demandes: [0, 10_000, 13_500, 14_050] },
    "les deux avant la lecture": { demandes: [0, 10_000, 14_050, 14_200] },
    "un clic au moment de la redemande automatique": { relance: 19_000, clic: 19_600, demandes: [0, 10_000, 19_650], lecture: 19_900 },
    "la liste jamais relue": { lecture: null },
    "aucune demande relevée": { demandes: [] },
    "aucune redemande automatique connue": { demandes: [14_050] },
  })) assert.equal(verdict(ecart), false, nom);
});
