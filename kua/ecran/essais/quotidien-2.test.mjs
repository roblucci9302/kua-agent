// Gestes quotidiens, deuxième série (agent-selection, agent-mode-plan, agent-savoir-faire, agent-message-commit, agent-terminal-phrase) : ce qui
// se juge sans Kua. Les modes et leurs témoins, les projets posés, les textes partagés avec le faux modèle, les scénarios.
// Usage : node --test kua/ecran/essais/quotidien-2.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import { changes, CHOISIES, LIGNES_TEMOIN, MESSAGE_COMMIT, poserChangement, poserSavoir, SAVOIR, TERMINAL } from "../quotidien-2.mjs";

const NOMS = ["agent-selection", "agent-mode-plan", "agent-savoir-faire", "agent-message-commit", "agent-terminal-phrase"];
const ICI = dirname(fileURLToPath(import.meta.url));

function avecEspace(essai) {
  const espace = banc.preparerEspace(null, null);
  try {
    essai(espace);
  } finally {
    rmSync(espace.racine, { recursive: true, force: true });
  }
}

test("quotidien 2 : cinq modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(LIGNES_TEMOIN), NOMS);
  const source = readFileSync(join(ICI, "..", "quotidien-2.mjs"), "utf8");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

for (const temoin of [false, true]) {
  test(`quotidien 2 : le savoir-faire ${temoin ? "sans SKILL.md (témoin)" : "dans son SKILL.md"}`, () => avecEspace((espace) => {
    poserSavoir(espace, temoin);
    assert.equal(existsSync(join(espace.dossier, ".kilo", "skills", SAVOIR.nom, "SKILL.md")), !temoin);
  }));
}

test("quotidien 2 : un changement préparé, et les fichiers changés se lisent hors « .kilo »", () => avecEspace((espace) => {
  poserChangement(espace);
  assert.deepEqual(changes(espace), ["M  tarifs.py"]);
  poserSavoir(espace, false);
  assert.deepEqual(changes(espace), ["M  tarifs.py"]);
  writeFileSync(join(espace.dossier, "neuf.py"), "x = 1\n");
  assert.deepEqual(changes(espace), ["M  tarifs.py", "?? neuf.py"]);
}));

test("quotidien 2 : le faux modèle porte les mêmes textes que le banc", () => {
  const faux = readFileSync(join(ICI, "..", "..", "observer", "faux_modele.py"), "utf8");
  for (const texte of [MESSAGE_COMMIT, SAVOIR.nom]) assert.ok(faux.includes(`"${texte}"`), texte);
  assert.equal(CHOISIES, "def remise(prix):\n    return prix * TAUX  # SELECTION-BANC");
});

test("quotidien 2 : la phrase et la commande du terminal sont celles du faux modèle, et de la consigne du moteur", () => {
  const depot = join(ICI, "..", "..", "..");
  const faux = readFileSync(join(depot, "kua", "observer", "faux_modele.py"), "utf8");
  assert.ok(faux.includes(`COMMANDE_TERMINAL = "${TERMINAL.commande}"`));
  assert.ok(TERMINAL.piegee.includes(/PHRASE_PIEGE = "([^"]+)"/.exec(faux)[1]));
  assert.ok(!TERMINAL.phrase.includes(/PHRASE_PIEGE = "([^"]+)"/.exec(faux)[1]));
  const moteur = readFileSync(join(depot, "packages", "opencode", "src", "kua", "commande-terminal.ts"), "utf8");
  assert.ok(moteur.includes(/CONSIGNE_TERMINAL = "([^"]+)"/.exec(faux)[1]));
});

test("quotidien 2 : les scénarios jouent les cinq modes, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(readFileSync(join(ICI, "..", "scenarios", `${nom}.json`), "utf8")).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-2"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("quotidien-2-suite"), [NOMS[2], NOMS[3], "agent-refus"]);
  assert.deepEqual(modes("quotidien-2-terminal"), [NOMS[4], "agent-refus"]);
  for (const nom of NOMS) assert.deepEqual(modes(`temoin-quotidien-2-${nom.slice("agent-".length)}`), [`${nom}-temoin`, "agent-refus"]);
});
