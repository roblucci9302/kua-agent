// Je refuse la commande d'un agent secondaire, et tout s'arrête, vu du banc (agent-refus-famille) : le jugement et ses cas
// rouges, le parcours avec un faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/refus-famille.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import {
  FICHIER_REFUSE, GESTES_MAX, installerRefusFamille, MODE_FAMILLE, MODE_TEMOIN, MOT, QUESTIONS, REPONSE_SUITE, roleDe,
} from "../refus-famille.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const vert = (lignes) => enSilence(async () => (await lignes()).every(Boolean));

const demande = (role, horodatage) => ({ role, horodatage, geste: false });
// Le clic à 10, le repos à 12 : avant, les deux agents travaillent ; après le repos, seul le nouveau message part.
const bon = {
  envoi: banc.ENVOYEE, clique: "Refuser", libelle: "Refuser", instantClic: 10, repos: true, instantRepos: 12, lancee: false,
  suite: banc.ENVOYEE, reponse: true,
  demandes: [demande("principal", 1), demande("a", 2), demande("b", 3), demande("b", 11), demande("suite", 13)],
};
const avec = (...ajoutees) => ({ demandes: [...bon.demandes, ...ajoutees] });

test("vert quand tout s'arrête, même si l'autre agent fait encore un geste entre le clic et le repos", async () => {
  assert.ok(await vert(() => banc.jugerRefusFamille(bon)));
});

for (const [nom, defauts] of Object.entries({
  "la question n'est pas partie": { envoi: "composeur encore plein" },
  "le bouton Refuser manque": { clique: null },
  "l'agent n'est jamais au repos": { repos: false, instantRepos: null, suite: null, reponse: false },
  "la commande refusée a tourné": { lancee: true },
  "l'agent refusé redemande après le refus": avec(demande("a", 11)),
  "l'ancien tour reprend après le refus": avec(demande("principal", 11)),
  "l'autre agent travaille encore après le repos": avec(demande("b", 12.5)),
  "le nouveau message n'est pas parti": { suite: "composeur encore plein", reponse: false },
  "la réponse au nouveau message ne vient pas": { reponse: false },
}))
  test(`rouge si ${nom}`, async () => assert.ok(!await vert(() => banc.jugerRefusFamille({ ...bon, ...defauts }))));

const usager = (content) => ({ role: "user", content });

test("le rôle d'une demande est celui du dernier message qui porte un mot", () => {
  const texte = (c) => [c];
  assert.equal(roleDe([usager(QUESTIONS.lancer)], texte), "principal");
  assert.equal(roleDe([usager(`${MOT}-a Va.`)], texte), "a");
  assert.equal(roleDe([usager(`${MOT}-b Va.`), { role: "tool", content: "lu" }], texte), "b");
  assert.equal(roleDe([usager(QUESTIONS.lancer), usager(QUESTIONS.suite), usager("sans mot")], texte), "suite");
  assert.equal(roleDe([usager("kua-scenario:texte Bonjour")], texte), null);
});

/** Un faux Kua : les agents demandent au faux serveur à mesure que le banc regarde, l'horloge est la sienne. */
function fauxKua({ carte = true, second = true, arret = true, sansOutil = false } = {}) {
  const journal = [];
  let heure = 0;
  let clique = false;
  let suite = false;
  const noter = (question, resultats = 0) => journal.push({
    horodatage: ++heure, outils: ["bash", "read", "task"], absent: sansOutil ? ["task"] : [],
    corps: { messages: [usager(question), ...Array(resultats).fill({ role: "tool", content: "lu" })] },
  });
  const client = {
    evaluer: async (expression) => {
      if (expression === "CARTE") return carte && !clique;
      if (expression.startsWith("(ENVOYER)")) {
        if (!arret) noter(`${MOT}-b Va.`, 2);
        return true;
      }
      return suite && { reponse: true };
    },
  };
  const outils = installerRefusFamille({
    MODES: [], MODES_AGENT: {}, MESURES: {}, ENVOYEE: banc.ENVOYEE, EXPR_CARTE_LA: "CARTE", EXPR_ENVOYER: "ENVOYER",
    EXPR_ACTIVITE_VISIBLE: "0", BOUTONS: { fr: ["Autoriser une fois", "Refuser"] },
    ligne: (_nom, _attendu, _obtenu, juste) => juste,
    envoyerQuestion: async (_client, posee) => {
      if (posee === QUESTIONS.suite) {
        suite = true;
        // Le second agent d'un Kua qui n'arrête rien demande encore pendant que la réponse se prépare.
        noter(posee);
        if (!arret) noter(`${MOT}-b Va.`, 3);
      } else {
        noter(posee);
        noter(`${MOT}-a Va.`);
        if (second) noter(`${MOT}-b Va.`, 1);
      }
      return banc.ENVOYEE;
    },
    cliquerBoutonCarte: async () => {
      clique = true;
      return "Refuser";
    },
    exprFilApresReprise: (texte) => JSON.stringify(texte),
    attendre: async () => {},
    maintenant: () => (heure + 0.5) * 1000,
    panne: (message) => new Error(message),
    imageDe: async () => {},
    lireJournalFaux: () => journal,
    textesDe: (contenu) => [contenu],
    existe: () => false,
  });
  const contexte = { etat: { clientAgent: client }, espace: { dossier: "/essai" }, options: {}, delaiEtapeMs: 50 };
  return () => outils.lire({}, contexte);
}

test("le parcours : vert quand la famille s'arrête, rouge quand le second agent continue", async () => {
  assert.ok(await vert(fauxKua()));
  assert.ok(!await vert(fauxKua({ arret: false })));
});

test("sans carte, sans second agent ou sans outil, le banc ne conclut pas", async () => {
  await assert.rejects(enSilence(fauxKua({ carte: false })), /pas pu vérifier : la carte/);
  await assert.rejects(enSilence(fauxKua({ second: false })), /pas pu vérifier : le second agent/);
  await assert.rejects(enSilence(fauxKua({ sansOutil: true })), /pas pu vérifier : l'agent ne propose pas/);
});

test("les textes sont ceux du faux modèle", () => {
  const modele = lire("kua/observer/faux_modele.py");
  for (const texte of [MOT, FICHIER_REFUSE, REPONSE_SUITE]) assert.ok(modele.includes(JSON.stringify(texte)), texte);
  assert.ok(modele.includes(`GESTES_MAX = ${GESTES_MAX}`));
  assert.equal(QUESTIONS.suite, `${MOT}-suite Et maintenant ?`);
});

test("les modes : la commande demande l'accord, seul le témoin continue après un refus, et leurs scénarios", () => {
  const permission = { edit: "allow", bash: "ask" };
  assert.deepEqual(banc.MODES_AGENT[MODE_FAMILLE].moteur, { permission });
  assert.deepEqual(banc.MODES_AGENT[MODE_TEMOIN].moteur,
    { permission, reglages: { experimental: { continue_loop_on_deny: true } } });
  for (const mode of [MODE_FAMILLE, MODE_TEMOIN]) assert.ok(banc.MODES.includes(mode));
  assert.ok(MODES_REFUS.includes(MODE_FAMILLE));
  assert.ok(!MODES_REFUS.includes(MODE_TEMOIN));
  for (const [fichier, voulues] of [
    ["refus-famille", [["agent-fil", false], ["agent-refus", true], [MODE_FAMILLE, true]]],
    ["temoin-refus-famille", [["agent-refus", true], [MODE_TEMOIN, false]]],
  ]) {
    const { etapes } = JSON.parse(lire(`kua/ecran/scenarios/${fichier}.json`));
    assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), voulues);
  }
});
