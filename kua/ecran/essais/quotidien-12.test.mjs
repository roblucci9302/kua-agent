// Recherche sur le web puis élément désigné dans le navigateur intégré : ce qui se juge sans Kua ni réseau.
// Usage : node --test kua/ecran/essais/quotidien-12.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q12 from "../quotidien-12.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(ICI, ...chemin), "utf8");
const source = (...chemin) => lire("..", "..", "..", "packages", ...chemin);
const RECHERCHE = "agent-recherche-web";

test("recherche : le mode, son témoin qui ne change que la réponse à la carte, et la ligne en écart", () => {
  for (const [mode, temoin] of [[RECHERCHE, false], [`${RECHERCHE}-temoin`, true]]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
  }
  const [normal, temoin] = [banc.MODES_AGENT[RECHERCHE], banc.MODES_AGENT[`${RECHERCHE}-temoin`]];
  assert.deepEqual(normal.moteur, temoin.moteur);
  assert.equal(normal.moteur.permission.websearch, "ask");
  assert.deepEqual(q12.LIGNES_TEMOIN[RECHERCHE], ["les résultats arrivent à l'agent"]);
  assert.ok(lire("..", "quotidien-12.mjs").includes("juger(LIGNES_TEMOIN[RECHERCHE][0]"));
});

test("recherche : les résultats comptent avec une adresse https, pas un refus ni un texte sans adresse", () => {
  assert.equal(q12.etatResultats('{"results":[{"url":"https://exemple.invalid/notes"}]}'), q12.RESULTATS_RECUS);
  assert.equal(q12.etatResultats(""), "aucun message d'outil");
  assert.equal(q12.etatResultats("The user rejected permission to use this specific tool call."), "un message sans adresse https");
});

test("recherche : un service en panne ou limité n'est pas jugé, un refus l'est", () => {
  const moteur = source("opencode", "src", "kua", "recherche.ts");
  for (const phrase of q12.PHRASES_SERVICE) assert.ok(moteur.includes(phrase), phrase);
  for (const texte of [...q12.PHRASES_SERVICE, "Error: rate limit exceeded", "status code 429"]) assert.equal(q12.serviceEnPanne(texte), true, texte);
  assert.equal(q12.serviceEnPanne("The user rejected permission to use this specific tool call."), false);
  // Une page trouvée qui parle de limite de débit est un résultat.
  assert.equal(q12.serviceEnPanne("https://exemple.invalid/429 rate limit"), false);
});

test("recherche : la carte nomme la recherche web et montre ma question", () => {
  assert.equal(q12.carteVue(["L’agent demande un accord Recherche Web Visual Studio Code release notes"]), q12.CARTE_MONTRE);
  assert.equal(q12.carteVue(["Recherche Web"]), "recherche web : oui, ma question : non");
  assert.equal(q12.carteVue([]), "recherche web : non, ma question : non");
});

test("recherche : le banc et le faux modèle emploient la même question et la même fin", () => {
  const fauxModele = lire("..", "..", "observer", "faux_modele.py");
  assert.ok(fauxModele.includes(`QUESTION_RECHERCHE = "${q12.QUESTION}"`));
  assert.ok(fauxModele.includes(q12.FIN_RECHERCHE));
});

test("recherche : un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q12.installerQuotidien12(sans);
  await assert.rejects(sans.MESURES[`${RECHERCHE}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("recherche : les scénarios jouent le mode, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-12-recherche"), [RECHERCHE, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-12-recherche"), [`${RECHERCHE}-temoin`, "agent-refus"]);
});

const ELEMENT = "agent-designer-element";

test("élément : le mode, son témoin qui ne change que la page, et la ligne en écart", () => {
  for (const [mode, temoin] of [[ELEMENT, false], [`${ELEMENT}-temoin`, true]]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
  }
  assert.deepEqual(q12.LIGNES_TEMOIN[ELEMENT], ["l'élément que je désigne est joint à ma demande"]);
  assert.ok(lire("..", "quotidien-12.mjs").includes("juger(LIGNES_TEMOIN[ELEMENT][0]"));
  assert.notEqual(q12.pageDuBanc(false), q12.pageDuBanc(true));
  const fauxModele = lire("..", "..", "observer", "faux_modele.py");
  for (const texte of [q12.pageDuBanc(false), q12.pageDuBanc(true), q12.BOUTON_BANC, q12.TEXTE_BANC]) assert.ok(fauxModele.includes(texte), texte);
});

test("élément : le banc emploie le réglage, les libellés et les classes de Kua", () => {
  assert.ok(source("kilo-vscode", "src", "extension.ts").includes('getConfiguration("kilo-code.new.experimental").get("browserAutomation"'));
  const fr = source("kilo-vscode", "webview-ui", "agent-manager", "i18n", "fr.ts");
  for (const [cle, texte] of Object.entries(q12.LIBELLES)) assert.ok(fr.includes(`"agentManager.browser.${cle}": ${JSON.stringify(texte)}`), cle);
  const vue = source("kilo-vscode", "webview-ui", "browser", "BrowserPanel.tsx");
  for (const classe of ["am-browser-url", "am-browser-inspect", "am-browser-toolbar"]) assert.ok(vue.includes(classe), classe);
  assert.ok(source("kilo-vscode", "webview-ui", "browser", "StreamViewport.tsx").includes('class="am-browser-stream" data-ready="false"'));
});

test("élément : ce qui est joint se lit à son repère, ce que l'agent reçoit doit le porter avec mon mot", () => {
  assert.equal(q12.elementJoint(["Navigateur intégré (1) button#kua-bouton-banc"]), "kua-bouton-banc");
  assert.equal(q12.elementJoint(["Navigateur intégré (1) #kua-texte-banc"]), "kua-texte-banc");
  assert.equal(q12.elementJoint([]), "aucun");
  const recu = `## Browser Feedback\n\n- #kua-bouton-banc\n\n${q12.MOT}`;
  assert.equal(q12.etatRecu(recu, q12.BOUTON_BANC), q12.RECU_ENTIER);
  assert.equal(q12.etatRecu(q12.MOT, q12.BOUTON_BANC), "référence : non, élément joint : non, mon mot : oui");
  assert.equal(q12.etatRecu(recu, "aucun"), "référence : oui, élément joint : non, mon mot : oui");
});

test("élément : les scénarios jouent le mode, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-12-element"), [ELEMENT, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-12-element"), [`${ELEMENT}-temoin`, "agent-refus"]);
});
