// L'agent agit sur un site public : ce qui se juge sans Kua.
// Usage : node --test kua/ecran/essais/quotidien-15.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q15 from "../quotidien-15.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(ICI, ...chemin), "utf8");
const FAUX = lire("..", "..", "observer", "faux_modele.py");
const MODE = "agent-navigateur-public";
const REFUS = `${MODE}-refus`;

test("les deux modes, leurs témoins et la seule ligne en écart de chacun", () => {
  for (const base of [MODE, REFUS]) {
    for (const [mode, temoin] of [[base, false], [`${base}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
      assert.equal(banc.MODES_AGENT[mode].moteur.permission.browser_act, "allow", "le réglage le plus large est posé");
    }
    assert.equal(q15.LIGNES_TEMOIN[base].length, 1);
  }
});

test("la page, la saisie et les textes sont ceux du faux modèle", () => {
  for (const texte of [`"${q15.PAGE}"`, `"${q15.CHAMP}"), "${q15.SAISIE}"`, `"${q15.BOUTON}"`, q15.FIN, q15.SANS_REPERE, '"public-refus"'])
    assert.ok(FAUX.includes(texte), texte);
});

test("une carte incomplète dit ce qui manque", () => {
  assert.equal(q15.carteDit("Écrire « Awa » dans « Text input » https://www.selenium.dev", q15.CARTE_ECRIRE), "entière");
  assert.equal(q15.carteDit("Écrire dans « Text input » https://www.selenium.dev", q15.CARTE_ECRIRE), "il manque : « Awa »");
  assert.equal(q15.carteDit("Cliquer sur « Submit »", q15.CARTE_CLIQUER), "il manque : https://www.selenium.dev");
});

test("un mot de passe rempli, ou une page rendue, n'est pas un refus", () => {
  assert.equal(q15.motDePasseRefuse("The browser could not do it: Secret fields are never filled."), true);
  assert.equal(q15.motDePasseRefuse("URL: https://www.selenium.dev\nPage content:\n- textbox"), false);
  assert.equal(q15.motDePasseRefuse(""), false);
});

test("le formulaire n'est reçu qu'avec ma saisie et la réponse du site", () => {
  const bon = "URL: https://www.selenium.dev/selenium/web/submitted-form.html?my-text=Awa&my-password=\nPage content:\n- paragraph: Received!";
  assert.equal(q15.recuParLeSite(bon), true);
  assert.equal(q15.recuParLeSite(bon.replace("Awa", "")), false);
  assert.equal(q15.recuParLeSite(bon.replace("Received!", "")), false);
});

test("un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q15.installerQuotidien15(sans);
  for (const base of [MODE, REFUS])
    await assert.rejects(sans.MESURES[`${base}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("les scénarios jouent les modes, et un seul témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("navigateur-public"), [MODE, "agent-fil", REFUS]);
  assert.deepEqual(modes("temoin-navigateur-public"), ["agent-refus", `${MODE}-temoin`]);
  assert.deepEqual(modes("temoin-navigateur-public-refus"), ["agent-refus", `${REFUS}-temoin`]);
});
