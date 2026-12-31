// Gestes de conversation (agent-question, agent-attente, agent-regles, agent-regles-motif, agent-mode-question, agent-historique) : ce qui se
// juge sans Kua. Les modes et leurs témoins, le projet et ses règles, le texte reçu, les textes partagés avec le faux
// modèle, et les scénarios.
// Usage : node --test kua/ecran/essais/conversation.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CHOIX, LIGNES_TEMOIN, poserRegles, poserReglesMotif, REGLES_CURSOR, REGLE_RACINE, REGLE_SOUS_DOSSIER, textesRecus, TITRES } from "../conversation.mjs";
import * as banc from "../mesurer-coque.mjs";

const NOMS = ["agent-question", "agent-attente", "agent-regles", "agent-regles-motif", "agent-mode-question", "agent-historique"];
const ICI = dirname(fileURLToPath(import.meta.url));

test("conversation : six modes, leurs six témoins et les lignes que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(LIGNES_TEMOIN), NOMS);
  const source = readFileSync(join(ICI, "..", "conversation.mjs"), "utf8");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
      assert.ok(banc.MODES_AGENT[mode].moteur, mode);
    }
    // Chaque ligne nommée d'un témoin est jugée par un parcours.
    LIGNES_TEMOIN[nom].forEach((_, i) => assert.ok(source.includes(`juger(LIGNES_TEMOIN["${nom}"][${i}]`), `${nom} ${i}`));
  }
});

for (const temoin of [false, true]) {
  test(`conversation : le projet d'essai ${temoin ? "sans AGENTS.md (témoin)" : "avec ses deux AGENTS.md"}`, () => {
    const espace = banc.preparerEspace(null, null);
    try {
      poserRegles(espace, temoin);
      assert.equal(existsSync(join(espace.dossier, "AGENTS.md")), !temoin);
      assert.equal(existsSync(join(espace.dossier, "module", "AGENTS.md")), !temoin);
      assert.ok(existsSync(join(espace.dossier, "module", "donnees.py")));
    } finally {
      rmSync(espace.racine, { recursive: true, force: true });
    }
  });
}

for (const temoin of [false, true]) {
  test(`conversation : quatre règles au format de Cursor, ${temoin ? "le motif du module à côté (témoin)" : "une par façon de s'activer"}`, () => {
    const espace = banc.preparerEspace(null, null);
    try {
      poserReglesMotif(espace, temoin);
      const lire = (nom) => readFileSync(join(espace.dossier, ".cursor", "rules", `${nom}.mdc`), "utf8");
      assert.ok(lire("module").startsWith(`---\ndescription: \nglobs: module/**/*.${temoin ? "ts" : "py"}\nalwaysApply: false\n---\n`));
      assert.ok(lire("module").includes(REGLES_CURSOR.motif));
      assert.ok(lire("toujours").includes("alwaysApply: true"));
      assert.ok(lire("composants").includes("globs: **/*.tsx"));
      assert.ok(lire("migrations").includes(`description: ${REGLES_CURSOR.description}`));
      assert.ok(existsSync(join(espace.dossier, "module", "donnees.py")));
      assert.ok(!existsSync(join(espace.dossier, "AGENTS.md")));
    } finally {
      rmSync(espace.racine, { recursive: true, force: true });
    }
  });
}

test("conversation : le texte reçu se lit par rôle", () => {
  const requete = { corps: { messages: [{ role: "system", content: "UN" }, { role: "user", content: [{ type: "text", text: "DEUX" }] }, { role: "tool", content: 'x="Par montant"' }] } };
  assert.equal(textesRecus(requete), 'UN\nDEUX\nx="Par montant"');
  assert.equal(textesRecus(requete, "user"), "DEUX");
  assert.ok(textesRecus(requete, "tool").includes(`="${CHOIX[1]}"`));
  assert.equal(textesRecus(undefined, "tool"), "");
});

test("conversation : le faux modèle porte les mêmes réponses et titres que le banc", () => {
  const faux = readFileSync(join(ICI, "..", "..", "observer", "faux_modele.py"), "utf8");
  for (const texte of [...CHOIX, ...TITRES]) assert.ok(faux.includes(`"${texte}"`), texte);
  assert.notEqual(REGLE_RACINE, REGLE_SOUS_DOSSIER);
});

test("conversation : les scénarios jouent les six modes, et les témoins seuls", () => {
  const modes = (nom) => JSON.parse(readFileSync(join(ICI, "..", "scenarios", nom), "utf8")).etapes.map((e) => e.mode);
  // Un scénario porte cinq étapes au plus : les règles à motif et l'historique ont le leur.
  assert.deepEqual(modes("conversation.json"), ["agent-question", "agent-attente", "agent-regles", "agent-mode-question", "agent-refus"]);
  assert.deepEqual(modes("conversation-historique.json"), ["agent-historique", "agent-refus"]);
  assert.deepEqual(modes("regles-motif.json"), ["agent-regles-motif", "agent-fil", "agent-refus"]);
  assert.deepEqual(modes("temoin-regles-motif.json"), ["agent-refus", "agent-regles-motif-temoin"]);
  assert.deepEqual(modes("temoin-conversation.json"), ["agent-refus", "agent-question-temoin"]);
});
