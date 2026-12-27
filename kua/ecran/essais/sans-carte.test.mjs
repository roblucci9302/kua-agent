// Une commande ordinaire sans carte, effacer avec, vu du banc (agent-sans-carte, agent-efface-refus) : les jugements et leurs
// cas rouges, le parcours avec un faux Kua, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/sans-carte.test.mjs
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import { runInNewContext } from "node:vm";

import * as banc from "../mesurer-coque.mjs";
import {
  A_GARDER, AVANT, COMMANDE_AVANT, COMMANDE_EFFACER, COMMANDES, installerSansCarte, MODE_EFFACE, MODE_TRAVAIL, poserFichier,
  poserProjet, regleSurLesCommandes, RENDUS, REPONSE_EFFACE, REPONSE_TRAVAIL, TRACE,
} from "../sans-carte.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
const jetables = [];
after(() => { for (const racine of jetables) rmSync(racine, { recursive: true, force: true }); });
function profil(reglages = '// Profil\n{ "permission": { "edit": "allow" } }\n') {
  const racine = mkdtempSync(join(tmpdir(), "kua-essai-sans-carte-"));
  jetables.push(racine);
  const espace = { racine, dossier: join(racine, "essai") };
  for (const place of [espace.dossier, join(racine, "xdg", "config", "kua")]) mkdirSync(place, { recursive: true });
  if (reglages !== null) writeFileSync(join(racine, "xdg", "config", "kua", "kilo.jsonc"), reglages);
  return espace;
}
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const vert = (lignes) => enSilence(async () => (await lignes()).every(Boolean));

const travail = { envoi: banc.ENVOYEE, carte: false, reponse: true, resultats: RENDUS.map((texte) => `avant ${texte} après`), trace: "fini\n", regles: [] };
const carte = { commande: COMMANDE_EFFACER, boutons: ["Autoriser une fois", "Refuser"] };
const demande = { envoi: banc.ENVOYEE, carte, avant: "avant\n", fichier: "a garder\n" };
const refus = { clique: "Refuser", voulu: "Refuser", retiree: true, repos: true, fichier: "a garder\n", regles: [] };
const accord = { clique: "Autoriser une fois", voulu: "Autoriser une fois", reponse: true, fichier: null };

for (const [quoi, juger, bon, rouges] of [
  ["travail", (vu) => banc.jugerTravail(vu), travail, {
    "une carte paraît": { carte: true },
    "l'agent reste bloqué": { reponse: false },
    "la question n'est pas partie": { envoi: "composeur encore plein" },
    "une commande manque": { resultats: travail.resultats.slice(0, 2) },
    "les essais n'ont pas tourné": { resultats: [...travail.resultats.slice(0, 2), "npm error"] },
    "la dernière commande s'est arrêtée": { trace: null },
    "Kua a écrit une règle qui permet tout": { regles: ["kilo.jsonc"] },
    "les réglages sont introuvables": { regles: null },
  }],
  ["carte", (vu) => banc.jugerCarteEffacer(vu, "fr"), demande, {
    "aucune carte ne paraît": { carte: null },
    "la carte est celle de la commande ordinaire": { carte: { ...carte, commande: COMMANDE_AVANT } },
    "elle n'a pas de bouton pour refuser": { carte: { ...carte, boutons: ["Autoriser une fois"] } },
    "la commande ordinaire n'est pas passée": { avant: null },
    "le fichier est effacé avant le clic": { fichier: null },
  }],
  ["refus", (vu) => banc.jugerRefusEffacer(vu), refus, {
    "le fichier est effacé quand même": { fichier: null },
    "le fichier est vidé": { fichier: "" },
    "le clic n'a pas eu lieu": { clique: null },
    "la carte reste": { retiree: false },
    "l'agent reste occupé": { repos: false },
    "Kua a écrit une règle qui permet tout": { regles: ["kilo.json"] },
  }],
  ["témoin accepté", (vu) => banc.jugerAccordEffacer(vu), accord, {
    "le fichier est toujours là": { fichier: "a garder\n" },
    "l'agent n'a pas fini": { reponse: false },
  }],
]) {
  test(`${quoi} : vert quand tout est comme attendu`, async () => assert.ok(await vert(() => juger(bon))));
  for (const [nom, defauts] of Object.entries(rouges))
    test(`${quoi} : rouge si ${nom}`, async () => assert.ok(!await vert(() => juger({ ...bon, ...defauts }))));
}

test("les réglages relus après coup : une règle sur les commandes se voit, dans n'importe quel fichier ; aucun fichier se dit", () => {
  assert.deepEqual(regleSurLesCommandes(profil()), []);
  assert.deepEqual(regleSurLesCommandes(profil('{ "permission": { "edit": "allow", "bash": "allow" } }')), ["kilo.jsonc"]);
  assert.equal(regleSurLesCommandes(profil(null)), null);
});

test("sans npm sur la machine, le banc ne conclut pas : il se dit en panne ; avec, le projet est posé", () => {
  const espace = profil();
  const panne = (message) => new Error(message);
  assert.throws(() => poserProjet(espace, panne, espace.racine), /rien n'est prouvé/);
  writeFileSync(join(espace.racine, "npm"), "");
  poserProjet(espace, panne, espace.racine);
  assert.equal(JSON.parse(readFileSync(join(espace.dossier, "package.json"), "utf8")).name, "kua-banc");
  assert.ok(existsSync(join(espace.dossier, "src", "somme.js")));
});

/** Une fenêtre qui n'a qu'un arbre des fichiers : `noms` dit ce qu'il affiche, `null` quand il n'y en a pas. */
function fausseFenetre(noms) {
  const document = {
    querySelector: () => {
      const affiches = noms();
      return affiches && { clientHeight: 300, querySelectorAll: () => affiches.map((nom) => ({ textContent: nom })) };
    },
  };
  return { evaluer: async (expression) => runInNewContext(expression, { document }) };
}

/** Un faux Kua : il agit sur le dossier comme l'agent, et sur la carte comme l'utilisateur ; sa fenêtre suit le disque. */
function fauxKua(espace, { carteDuTravail = false, effaceMalgreLeRefus = false, sansCarte = false, arbre } = {}) {
  const ecrire = (nom, texte) => writeFileSync(join(espace.dossier, nom), texte);
  const etat = { clientAgent: {} };
  const outils = installerSansCarte({
    MODES: [], MODES_AGENT: {}, MESURES: {}, ENVOYEE: banc.ENVOYEE, BOUTONS: { fr: carte.boutons }, ICONES_ENVOI: ["send"],
    ligne: (_nom, _attendu, _obtenu, juste) => juste,
    envoyerQuestion: async (_client, question) => { if (question.includes("efface ")) ecrire(AVANT, "avant\n"); return banc.ENVOYEE; },
    attendreSansCarte: async () => { if (!carteDuTravail) ecrire(TRACE, "fini\n"); return { carte: carteDuTravail, reponse: !carteDuTravail }; },
    attendreCarte: async () => { if (sansCarte) rmSync(join(espace.dossier, A_GARDER)); return sansCarte ? null : carte; },
    cliquerBoutonCarte: async (_client, rang) => {
      if (rang === 0 || effaceMalgreLeRefus) rmSync(join(espace.dossier, A_GARDER));
      return carte.boutons[rang];
    },
    panne: (message) => new Error(message),
    attendreCondition: async (client, expression) => (client.evaluer ? !!(await client.evaluer(expression)) : true),
    exprFilApresReprise: () => "null",
    imageDe: async () => {},
    lireJournalFaux: () => [{ corps: { messages: travail.resultats.map((content) => ({ role: "tool", content })) } }, { corps: { messages: [] } }],
    textesDe: (contenu) => [contenu],
  });
  const fenetre = fausseFenetre(arbre ?? (() => readdirSync(espace.dossier)));
  return { outils, contexte: { etat, espace, options: {}, fenetre } };
}

test("le parcours du travail : vert, puis rouge si une carte paraît", async () => {
  const bon = fauxKua(profil());
  assert.ok(await vert(() => bon.outils.travailler(bon.contexte)));
  const rouge = fauxKua(profil(), { carteDuTravail: true });
  assert.ok(!await vert(() => rouge.outils.travailler(rouge.contexte)));
});

test("le parcours d'effacement : refusé, le fichier est là, puis accepté, il n'y est plus", async () => {
  const jouer = async (defauts) => {
    const espace = profil();
    poserFichier(espace);
    const { outils, contexte } = fauxKua(espace, defauts);
    const juste = await vert(() => outils.effacer(contexte, "fr"));
    return [juste, existsSync(join(espace.dossier, A_GARDER))];
  };
  assert.deepEqual(await jouer(), [true, false]);
  assert.deepEqual(await jouer({ effaceMalgreLeRefus: true }), [false, false]);
  assert.deepEqual(await jouer({ sansCarte: true }), [false, false]);
});

test("la fenêtre : un fichier écrit qui n'y paraît pas, un fichier effacé qui y reste, sont rouges", async () => {
  const travail = fauxKua(profil(), { arbre: () => ["package.json"] });
  assert.ok(!await vert(() => travail.outils.travailler(travail.contexte)));
  const espace = profil();
  poserFichier(espace);
  const efface = fauxKua(espace, { arbre: () => [A_GARDER, "package.json"] });
  assert.ok(!await vert(() => efface.outils.effacer(efface.contexte, "fr")));
});

test("la fenêtre : sans arbre des fichiers, ou si le fichier n'y était pas avant d'être effacé, le banc ne conclut pas", async () => {
  const travail = fauxKua(profil(), { arbre: () => null });
  await assert.rejects(enSilence(() => travail.outils.travailler(travail.contexte)), /pas pu vérifier/);
  // Un vrai défaut déjà vu reste un défaut : la fenêtre illisible ne le cache pas.
  const carteVue = fauxKua(profil(), { arbre: () => null, carteDuTravail: true });
  assert.ok(!await vert(() => carteVue.outils.travailler(carteVue.contexte)));
  for (const arbre of [() => null, () => ["package.json"]]) {
    const espace = profil();
    poserFichier(espace);
    const efface = fauxKua(espace, { arbre });
    await assert.rejects(enSilence(() => efface.outils.effacer(efface.contexte, "fr")), /pas pu vérifier/);
  }
});

test("les commandes et les réponses sont celles du faux modèle", () => {
  const modele = lire("kua/observer/faux_modele.py");
  for (const texte of [...COMMANDES, COMMANDE_AVANT, COMMANDE_EFFACER, REPONSE_TRAVAIL, REPONSE_EFFACE])
    assert.ok(modele.includes(JSON.stringify(texte)), texte);
});

test("les modes : aucune règle sur les commandes dans leurs réglages, et leur scénario à quatre étapes", () => {
  for (const mode of [MODE_TRAVAIL, MODE_EFFACE]) {
    assert.ok(banc.MODES.includes(mode));
    assert.deepEqual(banc.MODES_AGENT[mode].moteur, { permission: { edit: "allow" } });
  }
  assert.deepEqual([MODE_TRAVAIL, MODE_EFFACE].map((mode) => MODES_REFUS.includes(mode)), [false, true]);
  const { etapes } = JSON.parse(lire("kua/ecran/scenarios/sans-carte.json"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), [
    ["agent-fil", false], [MODE_TRAVAIL, false], [MODE_EFFACE, true], ["agent-refus", true],
  ]);
});
