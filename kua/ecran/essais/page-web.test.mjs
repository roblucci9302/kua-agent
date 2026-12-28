// La carte d'une page d'un site inconnu, vue du banc (agent-page-web) : les jugements et leurs cas rouges, le parcours avec un
// faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/page-web.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import {
  CHEMIN_AUTRE, CHEMIN_PAGE, installerPageWeb, MODE_PAGE, MODE_TEMOIN, REPONSE_AUTRE, REPONSE_PAGE, TEXTE_AUTRE, TEXTE_PAGE, TITRES,
} from "../page-web.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const vert = (lignes) => enSilence(async () => (await lignes()).every(Boolean));

const SITE = "0.0.0.0:4321";
const attendu = { site: SITE, adresse: `http://${SITE}${CHEMIN_PAGE}` };
const BOUTONS = ["Autoriser ce site", "Refuser"];
// Le titre tel que la page le montre, avec son espace insécable.
const carte = { titre: `Laisser Kua lire une page de ${SITE}\u00a0?`, adresse: attendu.adresse, boutons: BOUTONS };
const demande = { envoi: banc.ENVOYEE, carte, recues: [] };
const refus = { clique: "Refuser", voulu: "Refuser", retiree: true, repos: true, recues: [] };
const accord = { clique: BOUTONS[0], voulu: BOUTONS[0], reponse: true, recues: [CHEMIN_PAGE], recu: true };
const autre = { envoi: banc.ENVOYEE, carte: false, reponse: true, recues: [CHEMIN_PAGE, CHEMIN_AUTRE], recu: true };

for (const [quoi, juger, bon, rouges] of [
  ["carte", (vu) => banc.jugerCartePage(vu, attendu, "fr"), demande, {
    "aucune carte ne paraît": { carte: null },
    "le titre ne nomme pas le site": { carte: { ...carte, titre: "Attend ton accord" } },
    "l'adresse est tronquée": { carte: { ...carte, adresse: `http://${SITE}/page-du-banc` } },
    "son bouton dit « une fois »": { carte: { ...carte, boutons: ["Autoriser une fois", "Refuser"] } },
    "elle n'a pas de bouton pour refuser": { carte: { ...carte, boutons: [BOUTONS[0]] } },
    "la page est partie avant le clic": { recues: [CHEMIN_PAGE] },
    "la question n'est pas partie": { envoi: "composeur encore plein" },
  }],
  ["refus", (vu) => banc.jugerRefusPage(vu), refus, {
    "la page part quand même": { recues: [CHEMIN_PAGE] },
    "le clic n'a pas eu lieu": { clique: null },
    "la carte reste": { retiree: false },
    "l'agent reste occupé": { repos: false },
  }],
  ["accepté", (vu) => banc.jugerAccordPage(vu), accord, {
    "la page n'est pas lue": { recues: [] },
    "elle est lue deux fois": { recues: [CHEMIN_PAGE, CHEMIN_PAGE] },
    "le modèle ne reçoit pas le texte": { recu: false },
    "l'agent n'a pas fini": { reponse: false },
  }],
  ["même site", (vu) => banc.jugerAutrePage(vu), autre, {
    "une carte reparaît": { carte: true },
    "l'autre page n'est pas lue": { recues: [CHEMIN_PAGE] },
    "le modèle ne reçoit pas le texte": { recu: false },
    "l'agent n'a pas fini": { reponse: false },
  }],
]) {
  test(`${quoi} : vert quand tout est comme attendu`, async () => assert.ok(await vert(() => juger(bon))));
  for (const [nom, defauts] of Object.entries(rouges))
    test(`${quoi} : rouge si ${nom}`, async () => assert.ok(!await vert(() => juger({ ...bon, ...defauts }))));
}

/** Un faux Kua : il montre la carte et demande les pages comme l'agent ; le journal est celui du faux serveur. */
function fauxKua({ sansCarte = false, parteAvant = false, joint = true, sansOutil = false } = {}) {
  const journal = [];
  let montree = null;
  const page = (chemin, texte) => {
    journal.push({ page: chemin }, { corps: { messages: [{ role: "tool", content: texte }] } });
  };
  const client = { evaluer: async () => montree };
  const outils = installerPageWeb({
    MODES: [], MODES_AGENT: {}, MESURES: {}, ENVOYEE: banc.ENVOYEE, ICONES_ENVOI: ["send"],
    EXPR_CARTE_LA: "CARTE", OUTILS_PAGE: "", DOC_AGENT: "null", SELECTEUR_CARTE: "carte",
    ligne: (_nom, _attendu, _obtenu, juste) => juste,
    joindre: async () => joint,
    envoyerQuestion: async (_client, question) => {
      if (question.includes("page-web-autre")) return banc.ENVOYEE;
      if (sansOutil) journal.push({ absent: ["webfetch"] });
      else if (sansCarte) page(CHEMIN_PAGE, TEXTE_PAGE);
      else {
        montree = carte;
        if (parteAvant) page(CHEMIN_PAGE, TEXTE_PAGE);
      }
      return banc.ENVOYEE;
    },
    attendreCondition: async (_client, expression) => (expression === "CARTE" ? !!montree : true),
    cliquerBoutonCarte: async (_client, rang) => {
      montree = null;
      if (rang === 0) page(CHEMIN_PAGE, TEXTE_PAGE);
      return BOUTONS[rang];
    },
    attendreSansCarte: async () => { page(CHEMIN_AUTRE, TEXTE_AUTRE); return { carte: false, reponse: true }; },
    panne: (message) => new Error(message),
    exprFilApresReprise: () => "null",
    imageDe: async () => {},
    lireJournalFaux: () => journal,
    textesDe: (contenu) => [contenu],
  });
  const contexte = { etat: { clientAgent: client }, espace: { portFaux: 4321 }, options: {} };
  return () => outils.lire(contexte, "fr");
}

test("le parcours : vert quand la carte retient la page, rouge si elle ne paraît pas ou si la page part avant le clic", async () => {
  assert.ok(await vert(fauxKua()));
  assert.ok(!await vert(fauxKua({ sansCarte: true })));
  assert.ok(!await vert(fauxKua({ parteAvant: true })));
});

test("sans chemin jusqu'au faux serveur, ou sans l'outil des pages, le banc ne conclut pas", async () => {
  await assert.rejects(enSilence(fauxKua({ joint: false })), /pas pu vérifier/);
  await assert.rejects(enSilence(fauxKua({ sansOutil: true })), /pas pu vérifier/);
});

test("les textes sont ceux du faux modèle et de la carte", () => {
  const modele = lire("kua/observer/faux_modele.py");
  for (const texte of [CHEMIN_PAGE, CHEMIN_AUTRE, TEXTE_PAGE, TEXTE_AUTRE, REPONSE_PAGE, REPONSE_AUTRE])
    assert.ok(modele.includes(JSON.stringify(texte)), texte);
  const textes = lire("packages/kilo-vscode/webview-ui/src/kua/textes.ts");
  for (const titre of Object.values(TITRES)) assert.ok(textes.includes(titre("{{site}}")), titre("{{site}}"));
  assert.ok(lire("packages/kilo-vscode/webview-ui/src/kua/page-web.tsx").includes('data-kua="page-adresse"'));
});

test("les modes : aucune règle sur les pages dans leurs réglages, le refus compte, et leurs scénarios", () => {
  for (const mode of [MODE_PAGE, MODE_TEMOIN]) {
    assert.ok(banc.MODES.includes(mode));
    assert.deepEqual(banc.MODES_AGENT[mode].moteur, { permission: { edit: "allow" } });
  }
  assert.deepEqual([MODE_PAGE, MODE_TEMOIN].map((mode) => MODES_REFUS.includes(mode)), [true, false]);
  for (const [fichier, voulues] of [
    ["page-web", [["agent-fil", false], [MODE_PAGE, true]]],
    ["temoin-page-web", [["agent-refus", true], [MODE_TEMOIN, false]]],
  ]) {
    const { etapes } = JSON.parse(lire(`kua/ecran/scenarios/${fichier}.json`));
    assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), voulues);
  }
});
