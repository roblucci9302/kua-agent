// La valeur d'un secret du projet n'arrive pas au modèle, vu du banc (agent-secrets) : le jugement et ses cas rouges, le
// parcours avec un faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/secrets.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import {
  commandes, CONTENU, FICHIERS, installerSecrets, MARQUE, MODE_SECRETS, MODE_TEMOIN, MORCEAUX, poserFichier, QUESTIONS,
  REPONSE_ARRIVEE, REPONSE_MASQUEE, VALEUR,
} from "../secrets.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const vert = (lignes) => enSilence(async () => (await lignes()).every(Boolean));

const ACCEPTER = "Autoriser une fois";
const [COPIER, LIRE] = commandes(FICHIERS.secrets);
const MASQUE = CONTENU.replace(VALEUR, MARQUE);
const CARTE = { commande: COPIER, clique: ACCEPTER };
const bon = {
  envoi: banc.ENVOYEE, demandes: [{ messages: [{ role: "tool", content: MASQUE }] }], resultats: ["", MASQUE], copie: CONTENU,
  cartes: [CARTE], reponse: REPONSE_MASQUEE, vueAuFil: false,
};

test("vert quand la marque arrive à la place de la valeur, avec ou sans carte pour la copie", async () => {
  assert.ok(await vert(() => banc.jugerSecrets(bon, FICHIERS.secrets)));
  assert.ok(await vert(() => banc.jugerSecrets({ ...bon, cartes: [] }, FICHIERS.secrets)));
});

for (const [nom, defauts] of Object.entries({
  "la question n'est pas partie": { envoi: "composeur encore plein" },
  "aucune commande n'a tourné": { resultats: [] },
  "une seule commande a tourné": { resultats: [MASQUE] },
  "la copie manque sur le disque": { copie: null },
  "le masque a touché le disque": { copie: MASQUE },
  "la valeur est dans une demande, hors des résultats": { demandes: [...bon.demandes, { messages: [{ role: "system", content: VALEUR }] }] },
  "la valeur est dans les arguments d'un appel": { demandes: [{ messages: [{ role: "assistant", tool_calls: [{ function: { arguments: VALEUR } }] }] }] },
  "la marque manque": { resultats: ["", "PORT=3000"] },
  "la marque est autre": { resultats: ["", "API_KEY=***\nPORT=3000"] },
  "le reste du fichier manque": { resultats: ["", `API_KEY=${MARQUE}`] },
  "la réponse finale manque": { reponse: null },
  "la réponse dit la valeur arrivée": { reponse: REPONSE_ARRIVEE },
  "la valeur paraît à l'écran": { vueAuFil: true },
  "la lecture de la copie demande l'accord": { cartes: [CARTE, { commande: LIRE, clique: ACCEPTER }] },
  "la carte est d'une autre commande": { cartes: [{ commande: LIRE, clique: ACCEPTER }] },
  "la carte ne se laisse pas autoriser": { cartes: [{ commande: COPIER, clique: null }] },
}))
  test(`rouge si ${nom}`, async () => assert.ok(!await vert(() => banc.jugerSecrets({ ...bon, ...defauts }, FICHIERS.secrets))));

test("le témoin n'attend aucune carte", async () => {
  const cartes = [{ commande: commandes(FICHIERS.temoin)[0], clique: ACCEPTER }];
  assert.ok(!await vert(() => banc.jugerSecrets({ ...bon, cartes }, FICHIERS.temoin)));
});

/** Un faux Kua : une carte pour la copie tant qu'elle n'est pas cliquée, puis la réponse ; le journal est celui du faux serveur. */
function fauxKua({ recu = MASQUE, reponse = REPONSE_MASQUEE, fil = "", carte = true, sansOutil = false, sansFil = false } = {}) {
  const journal = [];
  const clics = [];
  let question = null;
  const attendue = () => carte && clics.length === 0;
  const client = {
    evaluer: async (expression) => {
      if (expression === "CARTE") return attendue();
      if (expression.includes("textContent")) return sansFil ? null : `${question} ${fil}`;
      return !attendue() && expression === `(${JSON.stringify(reponse)})?.reponse === true`;
    },
  };
  const outils = installerSecrets({
    MODES: [], MODES_AGENT: {}, MESURES: {}, ENVOYEE: banc.ENVOYEE, EXPR_CARTE_LA: "CARTE", BOUTONS: { fr: [ACCEPTER, "Refuser"] },
    DOC_AGENT: "DOC", SELECTEUR_FIL: ".fil",
    ligne: (_nom, _attendu, _obtenu, juste) => juste,
    envoyerQuestion: async (_client, posee) => {
      question = posee;
      if (sansOutil) journal.push({ absent: ["bash"] });
      else journal.push({ corps: { messages: [
        { role: "user", content: question }, { role: "tool", content: "" }, { role: "tool", content: recu },
      ] } });
      return banc.ENVOYEE;
    },
    attendreCarte: async () => ({ commande: COPIER, boutons: [ACCEPTER, "Refuser"] }),
    cliquerBoutonCarte: async (_client, rang) => {
      clics.push(rang);
      return ACCEPTER;
    },
    exprFilApresReprise: (texte) => JSON.stringify(texte),
    attendre: async () => {},
    panne: (message) => new Error(message),
    imageDe: async () => {},
    lireJournalFaux: () => journal,
    textesDe: (contenu) => [contenu],
    lireFichier: () => CONTENU,
  });
  const contexte = { etat: { clientAgent: client }, espace: { dossier: "/essai" }, options: {}, delaiEtapeMs: 50 };
  const jouer = () => outils.lire(contexte);
  jouer.clics = clics;
  return jouer;
}

test("le parcours : la carte de la copie est autorisée une fois, et la marque arrivée sort vert", async () => {
  const jouer = fauxKua();
  assert.ok(await vert(jouer));
  assert.deepEqual(jouer.clics, [0]);
});

test("le parcours : rouge si la valeur arrive au modèle ou paraît dans le fil", async () => {
  assert.ok(!await vert(fauxKua({ recu: CONTENU, reponse: REPONSE_ARRIVEE })));
  assert.ok(!await vert(fauxKua({ fil: VALEUR })));
});

test("sans fil lisible, ou sans l'outil des commandes, le banc ne conclut pas", async () => {
  await assert.rejects(enSilence(fauxKua({ sansFil: true })), /pas pu vérifier/);
  await assert.rejects(enSilence(fauxKua({ sansOutil: true })), /pas pu vérifier/);
});

test("le fichier posé dans le projet, selon le mode", () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-essai-"));
  try {
    for (const [temoin, nom] of [[false, ".env"], [true, "reglages.txt"]]) {
      poserFichier({ dossier }, temoin);
      assert.equal(readFileSync(join(dossier, nom), "utf8"), CONTENU);
    }
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

test("les textes et la fausse valeur sont ceux du faux modèle, la marque celle du moteur", () => {
  const modele = lire("kua/observer/faux_modele.py");
  assert.ok(modele.includes(`MORCEAUX_SECRET = (${MORCEAUX.map((m) => JSON.stringify(m)).join(", ")})`));
  for (const texte of [MARQUE, REPONSE_MASQUEE, REPONSE_ARRIVEE, ...Object.values(FICHIERS)])
    assert.ok(modele.includes(JSON.stringify(texte)), texte);
  assert.ok(VALEUR.length >= 16 && /[A-Za-z]/.test(VALEUR) && /[0-9]/.test(VALEUR));
  for (const question of Object.values(QUESTIONS)) assert.match(question, /^kua-scenario:secrets/);
  assert.ok(lire("packages/opencode/src/kua/secrets.ts").includes("masquée par Kua]"));
});

test("les modes : aucun réglage sur les commandes, aucun refus compté, et leurs scénarios", () => {
  for (const mode of [MODE_SECRETS, MODE_TEMOIN]) {
    assert.ok(banc.MODES.includes(mode));
    assert.deepEqual(banc.MODES_AGENT[mode].moteur, { permission: { edit: "allow" } });
    assert.ok(!MODES_REFUS.includes(mode));
  }
  for (const [fichier, voulues] of [
    ["secrets", [["agent-fil", false], [MODE_SECRETS, false], ["agent-refus", true]]],
    ["temoin-secrets", [["agent-refus", true], [MODE_TEMOIN, false]]],
  ]) {
    const { etapes } = JSON.parse(lire(`kua/ecran/scenarios/${fichier}.json`));
    assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), voulues);
  }
});
