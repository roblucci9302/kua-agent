// Gestes de conversation (agent-question, agent-attente, agent-regles, agent-mode-question, agent-historique) : ce qui se
// juge sans Kua. Les modes et leurs témoins, le projet et ses règles, le texte reçu, les textes partagés avec le faux
// modèle, et les scénarios.
// Usage : node --test kua/ecran/essais/conversation.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CHOIX, LIGNES_TEMOIN, poserRegles, REGLE_RACINE, REGLE_SOUS_DOSSIER, textesRecus, TITRES } from "../conversation.mjs";
import * as banc from "../mesurer-coque.mjs";

const NOMS = ["agent-question", "agent-attente", "agent-regles", "agent-mode-question", "agent-historique"];
const ICI = dirname(fileURLToPath(import.meta.url));

test("conversation : cinq modes, leurs cinq témoins et les lignes que chacun doit mettre en écart", () => {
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

test("conversation : les scénarios jouent les cinq modes, et le témoin seul", () => {
  const modes = (nom) => JSON.parse(readFileSync(join(ICI, "..", "scenarios", nom), "utf8")).etapes.map((e) => e.mode);
  // Un scénario porte cinq étapes au plus : le cinquième geste a le sien.
  assert.deepEqual(modes("conversation.json"), [...NOMS.slice(0, 4), "agent-refus"]);
  assert.deepEqual(modes("conversation-historique.json"), [NOMS[4], "agent-refus"]);
  assert.deepEqual(modes("temoin-conversation.json"), ["agent-refus", "agent-question-temoin"]);
});
