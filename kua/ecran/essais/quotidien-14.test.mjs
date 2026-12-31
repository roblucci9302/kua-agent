// Les tailles d'écran du navigateur intégré : ce qui se juge sans Kua.
// Usage : node --test kua/ecran/essais/quotidien-14.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q14 from "../quotidien-14.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(ICI, ...chemin), "utf8");
const FAUX = lire("..", "..", "observer", "faux_modele.py");
const MODE = "agent-navigateur-taille";

test("le mode, son témoin et la seule ligne en écart", () => {
  for (const [mode, temoin] of [[MODE, false], [`${MODE}-temoin`, true]]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
  }
  assert.deepEqual(q14.LIGNES_TEMOIN[MODE], ["la page reçoit 390 points de large"]);
  const module = lire("..", "quotidien-14.mjs");
  assert.ok(module.includes("juger(LIGNES_TEMOIN[TAILLE][0]"));
  assert.ok(module.includes("modeAgent.temoin ? ORDINATEUR : TELEPHONE"));
});

test("les noms du menu sont ceux du panneau, la page et les textes ceux du faux modèle", () => {
  const textes = lire("..", "..", "..", "packages", "kilo-vscode", "webview-ui", "src", "kua", "textes.ts");
  for (const nom of [q14.MENU, q14.VOLET, q14.TELEPHONE.nom, q14.ORDINATEUR.nom]) assert.ok(textes.includes(`"${nom}"`), nom);
  for (const texte of [`"${q14.PAGE}"`, q14.LARGEUR_RECUE, q14.BOUTON_RECU, q14.FIN, "#cible{right:10%;bottom:10%;width:20%;height:20%}"])
    assert.ok(FAUX.includes(texte), texte);
});

test("la page envoie sa largeur au départ et à chaque changement, et le nom du bouton cliqué", () => {
  const script = FAUX.match(/SCRIPT_TAILLE = """\n([\s\S]*?)"""/)[1];
  const ecoutes = {};
  const envois = [];
  const champ = { textContent: "" };
  const contexte = { innerWidth: 800 };
  new Function("document", "fetch", "addEventListener", "contexte", `with (contexte) {${script}}`)(
    { getElementById: () => champ, addEventListener: (type, fonction) => { ecoutes[type] = fonction; } },
    (adresse) => envois.push(adresse),
    (type, fonction) => { ecoutes[type] = fonction; },
    contexte,
  );
  contexte.innerWidth = 390;
  ecoutes.resize();
  ecoutes.click({ target: { id: "cible" } });
  assert.deepEqual(envois, [`${q14.LARGEUR_RECUE}800`, `${q14.LARGEUR_RECUE}390`, `${q14.BOUTON_RECU}cible`]);
  assert.equal(champ.textContent, 390);
});

test("le dernier envoi de la page est celui qui compte", () => {
  const journal = [{ page: `${q14.LARGEUR_RECUE}800` }, { outils: [] }, { page: `${q14.LARGEUR_RECUE}390` }, { page: "/autre" }];
  assert.equal(q14.dernierEnvoi(journal, q14.LARGEUR_RECUE), "390");
  assert.equal(q14.dernierEnvoi(journal, q14.BOUTON_RECU), undefined);
});

test("l'image entière se distingue d'une image coupée, déformée ou agrandie", () => {
  const volet = { left: 0, top: 0, width: 400, height: 422 };
  const boite = { left: 102.5, top: 0, width: 195, height: 422 };
  const bon = { volet, hote: boite, image: boite, points: { width: 780, height: 1688 } };
  assert.equal(q14.imageEntiere(bon, q14.TELEPHONE), "entière");
  const pleine = { left: 0, top: 0, width: 390, height: 844 };
  assert.equal(q14.imageEntiere({ ...bon, hote: pleine, image: pleine }, q14.TELEPHONE), "elle dépasse du volet");
  assert.equal(q14.imageEntiere({ ...bon, image: { ...boite, width: 100 } }, q14.TELEPHONE), "elle ne remplit pas sa place");
  assert.equal(q14.imageEntiere({ ...bon, points: { width: 800, height: 600 } }, q14.TELEPHONE), "elle n'a pas les proportions choisies");
  const grande = { left: 0, top: 0, width: 780, height: 1688 };
  assert.equal(q14.imageEntiere({ ...bon, volet: grande, hote: grande, image: grande }, q14.TELEPHONE), "elle est agrandie");
});

test("un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q14.installerQuotidien14(sans);
  await assert.rejects(sans.MESURES[`${MODE}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("les scénarios jouent le mode, et un seul témoin", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("navigateur-taille"), [MODE, "agent-fil", "agent-refus"]);
  assert.deepEqual(modes("temoin-navigateur-taille"), ["agent-refus", `${MODE}-temoin`]);
});
