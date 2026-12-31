// Gestes quotidiens, troisième série (agent-mentions, agent-ignorer, agent-mode-personnalise, agent-relire, agent-onglets) : ce qui
// se juge sans Kua. Les modes et leurs témoins, les projets posés, les textes partagés avec le faux modèle, les scénarios.
// Usage : node --test kua/ecran/essais/quotidien-3.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import { changes } from "../quotidien-2.mjs";
import { CACHE, exprRepli, LIGNES_TEMOIN, MODE_PERSO, poserIgnorer, poserMentions, poserModePerso, poserRelire, VOISIN } from "../quotidien-3.mjs";

const NOMS = ["agent-mentions", "agent-ignorer", "agent-mode-personnalise", "agent-relire", "agent-onglets"];
const ICI = dirname(fileURLToPath(import.meta.url));

function avecEspace(essai) {
  const espace = banc.preparerEspace(null, null);
  try {
    essai(espace);
  } finally {
    rmSync(espace.racine, { recursive: true, force: true });
  }
}

test("quotidien 3 : cinq modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(LIGNES_TEMOIN), NOMS);
  const source = readFileSync(join(ICI, "..", "quotidien-3.mjs"), "utf8");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

test("quotidien 3 : le dossier cité est intact, le changement est hors de lui", () => avecEspace((espace) => {
  poserMentions(espace);
  assert.deepEqual(changes(espace), ["M tarifs.py"]);
}));

for (const temoin of [false, true]) {
  test(`quotidien 3 : le projet ${temoin ? "sans .kilocodeignore (témoin)" : "avec son .kilocodeignore"}`, () => avecEspace((espace) => {
    poserIgnorer(espace, temoin);
    assert.equal(existsSync(join(espace.dossier, ".kilocodeignore")), !temoin);
    for (const f of [CACHE, VOISIN]) assert.ok(readFileSync(join(espace.dossier, f.nom), "utf8").includes(f.code));
  }));

  test(`quotidien 3 : le changement à relire ${temoin ? "absent (témoin)" : "non validé"}`, () => avecEspace((espace) => {
    poserRelire(espace, temoin);
    assert.deepEqual(changes(espace), temoin ? [] : ["M tarifs.py"]);
  }));
}

test("quotidien 3 : le mode du projet porte ses consignes", () => avecEspace((espace) => {
  poserModePerso(espace);
  const lu = readFileSync(join(espace.dossier, ".kilo", "agent", `${MODE_PERSO.fichier}.md`), "utf8");
  assert.ok(lu.includes(MODE_PERSO.consigne) && lu.includes("mode: primary"));
}));

test("quotidien 3 : le faux modèle lit les mêmes fichiers que le banc", () => {
  const faux = readFileSync(join(ICI, "..", "..", "observer", "faux_modele.py"), "utf8");
  for (const nom of [CACHE.nom, VOISIN.nom]) assert.ok(faux.includes(`"${nom}"`), nom);
});

test("quotidien 3 : les scénarios jouent les cinq modes, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(readFileSync(join(ICI, "..", "scenarios", `${nom}.json`), "utf8")).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-3"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("quotidien-3-suite"), [NOMS[2], NOMS[3], "agent-refus"]);
  assert.deepEqual(modes("quotidien-3-onglets"), [NOMS[4], "agent-refus"]);
  for (const nom of NOMS) assert.deepEqual(modes(`temoin-quotidien-3-${nom.slice("agent-".length)}`), [`${nom}-temoin`, "agent-refus"]);
});

test("quotidien 3 : le bouton de la consigne se lit dans le document de l'agent, pas dans celui de la vue", () => {
  const bouton = { textContent: "Voir la consigne" };
  const agent = { querySelector: (s) => (s === ".agent-manager-attribution-toggle" ? bouton : null) };
  const vue = { querySelector: () => null, getElementById: () => ({ contentDocument: agent }) };
  const lire = (doc) => new Function("document", `return ${exprRepli(`document.getElementById('cadre')?.contentDocument`)}`)(doc);
  assert.equal(lire(vue), "Voir la consigne");
  assert.equal(lire({ ...vue, getElementById: () => null }), "");
});
