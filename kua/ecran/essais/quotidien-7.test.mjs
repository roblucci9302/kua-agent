// Gestes quotidiens, septième série : ce qui se juge sans Kua. Les modes et leurs témoins, le jugement du commentaire reçu,
// les textes partagés avec le faux modèle, les scénarios. Usage : node --test kua/ecran/essais/quotidien-7.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q7 from "../quotidien-7.mjs";

const NOMS = ["agent-mention-terminal", "agent-mention-conversation", "agent-commentaire", "agent-plan-modifie"];
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(...chemin), "utf8");

test("quotidien 7 : quatre modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(q7.LIGNES_TEMOIN), NOMS);
  const source = lire(ICI, "..", "quotidien-7.mjs");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

test("quotidien 7 : le commentaire reçu porte le fichier, la bonne ligne et mon texte", () => {
  const recu = (ligne, texte = q7.COMMENTAIRE.texte) => `## Review Comments\n\n**total.py** (line ${ligne}):\n\`\`\`\nx\n\`\`\`\n${texte}`;
  assert.equal(q7.commentaireRecu(recu(2)), true);
  assert.equal(q7.commentaireRecu(recu(1)), false, "la mauvaise ligne");
  assert.equal(q7.commentaireRecu(recu(21)), false);
  assert.equal(q7.commentaireRecu(recu(2, "autre chose")), false);
  assert.equal(q7.commentaireRecu(q7.COMMENTAIRE.texte), false, "sans fichier ni ligne");
});

test("quotidien 7 : le plan reçu n'est le mien que si ma ligne est entre les balises « updated_plan »", () => {
  const recu = (dedans) => `Implement the plan above.\n\n<updated_plan>\n${dedans}\n</updated_plan>`;
  assert.equal(q7.planRecu(recu(`# Plan\n${q7.PLAN.ajout}`)), true);
  assert.equal(q7.planRecu(recu("# Plan")), false, "le plan sans ma ligne");
  assert.equal(q7.planRecu(`${recu("# Plan")}\n${q7.PLAN.ajout}`), false, "ma ligne hors des balises");
  assert.equal(q7.planRecu(`Implement the plan above. ${q7.PLAN.ajout}`), false, "sans balises");
});

test("quotidien 7 : l'expression qui lit l'éditeur est du JavaScript valide et rend les lignes affichées", () => {
  const document = { querySelectorAll: () => [{ textContent: "# Plan" }, { textContent: q7.PLAN.ajout }] };
  assert.equal(new Function("document", `return ${q7.EDITEUR_LU}`)(document), `# Plan\n${q7.PLAN.ajout}`);
});

test("quotidien 7 : un témoin qui n'atteint pas son geste dit « pas pu vérifier », jamais rouge ni vert", async () => {
  const faux = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, ENVOYEE: "envoyée", DOC_AGENT: "d", SELECTEUR_FIL: "fil",
    SELECTEUR_COMPOSEUR: "saisie", EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q7.installerQuotidien7(faux);
  await assert.rejects(faux.MESURES["agent-commentaire-temoin"](null, { etat: {} }), faux.EchecDemarrage);
});

test("quotidien 7 : le faux modèle et le banc disent les mêmes mots", () => {
  const faux = lire(ICI, "..", "..", "observer", "faux_modele.py");
  for (const mot of ["MENTIONS-BANC", "PREMIERE-BANC", "AVANT-RELECTURE-BANC", "COMMENTAIRE-CORRIGE-BANC", "COMMENTE-BANC", "RETOUR-BANC", q7.PLAN.debut, q7.PLAN.dernier, q7.PLAN.fin])
    assert.ok(faux.includes(mot), mot);
  assert.ok(faux.includes(JSON.stringify(q7.COMMENTAIRE.corrige).slice(1, -1)), "le contenu corrigé");
});

test("quotidien 7 : les scénarios jouent les quatre modes, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-7"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("quotidien-7-suite"), [NOMS[2], "agent-refus"]);
  for (const nom of NOMS.slice(0, 3)) assert.deepEqual(modes(`temoin-quotidien-7-${nom.slice("agent-".length)}`), [`${nom}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("plan-modifie"), [NOMS[3], "agent-refus"]);
  assert.deepEqual(modes("temoin-plan-modifie"), [`${NOMS[3]}-temoin`, "agent-refus"]);
});
