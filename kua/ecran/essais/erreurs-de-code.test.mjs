// L'agent voit l'erreur de code qu'il vient d'écrire, puis la corrige, vu du banc (agent-erreurs-de-code) : le jugement et ses
// cas rouges, le parcours avec un faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/erreurs-de-code.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import {
  CONTENUS, installerErreursDeCode, MESSAGE_ERREUR, MODE_ERREURS, MODE_TEMOIN, QUESTIONS, REPONSE_CORRIGEE, REPONSE_JAMAIS,
  TENTATIVES_MAX,
} from "../erreurs-de-code.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const vert = (lignes) => enSilence(async () => (await lignes()).every(Boolean));

const FICHIER = "erreurs-du-banc.ts";
const ECRIT = "Wrote file successfully.";
const bloc = (ligne, message = MESSAGE_ERREUR, fichier = FICHIER) =>
  `${ECRIT}\n\nLSP errors detected in this file, please fix:\n<diagnostics file="/essai/${fichier}">\nERROR [${ligne}:14] ${message}\n</diagnostics>`;
const MANQUE = `${ECRIT}\n\nNot checked for code errors: /essai/${FICHIER}`;
const bon = {
  envoi: banc.ENVOYEE, ecritures: [MANQUE, bloc(2), ECRIT], disque: CONTENUS.corrige,
  carte: false, reponse: REPONSE_CORRIGEE, onglet: false,
};

test("vert quand l'erreur arrive, même à la deuxième écriture, puis la correction passe", async () => {
  assert.ok(await vert(() => banc.jugerErreursDeCode(bon, FICHIER)));
  assert.ok(await vert(() => banc.jugerErreursDeCode({ ...bon, ecritures: [bloc(2), ECRIT] }, FICHIER)));
});

for (const [nom, defauts] of Object.entries({
  "la question n'est pas partie": { envoi: "composeur encore plein" },
  "rien n'est écrit": { ecritures: [] },
  "l'erreur n'arrive jamais": { ecritures: [MANQUE, ECRIT, ECRIT], reponse: REPONSE_JAMAIS },
  "le numéro de ligne est faux": { ecritures: [bloc(1), ECRIT] },
  "le message est autre": { ecritures: [bloc(2, "Cannot find name 'total'."), ECRIT] },
  "l'erreur nomme un autre fichier": { ecritures: [bloc(2, MESSAGE_ERREUR, "exemple.ts"), ECRIT] },
  "aucune écriture ne suit l'erreur": { ecritures: [bloc(2)] },
  "l'erreur reste après la correction": { ecritures: [bloc(2), bloc(2)] },
  "la correction n'est pas vérifiée": { ecritures: [bloc(2), MANQUE] },
  "la correction échoue": { ecritures: [bloc(2), "Error: permission denied"] },
  "le fichier garde la faute": { disque: CONTENUS.douze },
  "le fichier n'existe pas": { disque: null },
  "une carte paraît": { carte: true },
  "la réponse finale manque": { reponse: null },
  "le fichier a eu un onglet": { onglet: true },
  "il faut trop de tentatives": { ecritures: [...Array(TENTATIVES_MAX).fill(MANQUE), bloc(2), ECRIT] },
}))
  test(`rouge si ${nom}`, async () => assert.ok(!await vert(() => banc.jugerErreursDeCode({ ...bon, ...defauts }, FICHIER))));

/** Un faux Kua : le journal est celui du faux serveur, à la fin de la conversation. */
function fauxKua({ ecritures = bon.ecritures, reponse = REPONSE_CORRIGEE, onglets = ["exemple.ts"], disque = CONTENUS.corrige, sansOutil = false } = {}) {
  const journal = [];
  let question = null;
  const client = { evaluer: async (expression) => expression === "CARTE" ? false : expression.includes(reponse) };
  const fenetre = { evaluer: async () => onglets };
  const outils = installerErreursDeCode({
    MODES: [], MODES_AGENT: {}, MESURES: {}, ENVOYEE: banc.ENVOYEE, EXPR_CARTE_LA: "CARTE",
    ligne: (_nom, _attendu, _obtenu, juste) => juste,
    envoyerQuestion: async (_client, posee) => {
      question = posee;
      if (sansOutil) journal.push({ absent: ["write"] });
      else {
        const messages = [{ role: "user", content: question }, { role: "tool", content: "lu" }];
        journal.push({ corps: { messages: [...messages, ...ecritures.map((content) => ({ role: "tool", content }))] } });
      }
      return banc.ENVOYEE;
    },
    exprFilApresReprise: (texte) => JSON.stringify(texte),
    attendre: async () => {},
    panne: (message) => new Error(message),
    imageDe: async () => {},
    lireJournalFaux: () => journal,
    textesDe: (contenu) => [contenu],
    lireFichier: () => disque,
  });
  const contexte = { etat: { clientAgent: client }, espace: { dossier: "/essai" }, options: {}, delaiEtapeMs: 50 };
  return () => outils.lire(fenetre, contexte);
}

test("le parcours : vert avec l'erreur puis la correction, rouge sans l'erreur ou avec un onglet", async () => {
  assert.ok(await vert(fauxKua()));
  assert.ok(!await vert(fauxKua({ ecritures: [MANQUE, ECRIT], reponse: REPONSE_JAMAIS })));
  assert.ok(!await vert(fauxKua({ onglets: ["exemple.ts", FICHIER] })));
});

test("sans barre d'onglets lisible, ou sans l'outil d'écriture, le banc ne conclut pas", async () => {
  await assert.rejects(enSilence(fauxKua({ onglets: [] })), /pas pu vérifier/);
  await assert.rejects(enSilence(fauxKua({ sansOutil: true })), /pas pu vérifier/);
});

test("les textes sont ceux du faux modèle et du moteur", () => {
  const modele = lire("kua/observer/faux_modele.py");
  for (const texte of [MESSAGE_ERREUR, REPONSE_CORRIGEE, REPONSE_JAMAIS, ...Object.values(CONTENUS)])
    assert.ok(modele.includes(JSON.stringify(texte)), texte);
  for (const question of Object.values(QUESTIONS)) assert.match(question, /^kua-scenario:erreurs-de-code/);
  assert.ok(modele.includes(`TENTATIVES_MAX = ${TENTATIVES_MAX}`));
  assert.ok(lire("packages/opencode/src/kua/erreurs-de-code.ts").includes('annonce("Not checked for code errors:")'));
  assert.ok(lire("packages/opencode/src/tool/write.ts").includes("LSP errors detected in this file"));
});

test("les modes : l'écriture permise sans carte, aucun refus compté, et leurs scénarios", () => {
  for (const mode of [MODE_ERREURS, MODE_TEMOIN]) {
    assert.ok(banc.MODES.includes(mode));
    assert.deepEqual(banc.MODES_AGENT[mode].moteur, { permission: { edit: "allow" } });
    assert.ok(!MODES_REFUS.includes(mode));
  }
  for (const [fichier, voulues] of [
    ["erreurs-de-code", [["agent-fil", false], [MODE_ERREURS, false], ["agent-refus", true]]],
    ["temoin-erreurs-de-code", [["agent-refus", true], [MODE_TEMOIN, false]]],
  ]) {
    const { etapes } = JSON.parse(lire(`kua/ecran/scenarios/${fichier}.json`));
    assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), voulues);
  }
});
