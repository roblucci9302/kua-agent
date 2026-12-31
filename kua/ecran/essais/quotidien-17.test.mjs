// L'agent modifie un carnet Jupyter : ce qui se juge sans Kua.
// Usage : node --test kua/ecran/essais/quotidien-17.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q17 from "../quotidien-17.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(ICI, ...chemin), "utf8");
const FAUX = lire("..", "..", "observer", "faux_modele.py");
const MODE = "agent-carnet";
const REFUS = `${MODE}-refus`;

test("carnet : les deux modes, leurs témoins et la seule ligne en écart de chacun", () => {
  for (const base of [MODE, REFUS]) {
    for (const [mode, temoin] of [[base, false], [`${base}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
      assert.equal(banc.MODES_AGENT[mode].moteur.permission.edit, "ask", "la règle des fichiers, pas une règle de carnet");
    }
    assert.equal(q17.LIGNES_TEMOIN[base].length, 1);
  }
});

test("carnet : le nom, la cellule et les textes sont ceux du faux modèle", () => {
  for (const texte of [`CARNET = "${q17.NOM}"`, `"${q17.CELLULE}"`, q17.FIN, q17.ILLISIBLE]) assert.ok(FAUX.includes(texte), texte);
});

test("carnet : une cellule mal placée, une sortie perdue ou un fichier abîmé ne passe pas", () => {
  const depart = JSON.parse(q17.DEPART);
  const neuve = { cell_type: "code", metadata: {}, outputs: [], source: [q17.CELLULE] };
  const avec = (cells) => q17.etatDuCarnet(JSON.stringify({ ...depart, cells }));
  const [titre, code, fin] = depart.cells;
  assert.equal(avec([titre, code, neuve, fin]), q17.AVEC_CELLULE);
  for (const cells of [[titre, code, fin], [titre, neuve, code, fin], [titre, { ...code, outputs: [] }, neuve, fin], [titre, code, { ...neuve, cell_type: "markdown" }, fin]])
    assert.notEqual(avec(cells), q17.AVEC_CELLULE);
  assert.equal(q17.etatDuCarnet(q17.DEPART.slice(0, 80)), "carnet illisible");
});

test("carnet : un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = { MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok, ouvrirVueAgent: async () => ({ pret: false, resultat: false }) };
  q17.installerQuotidien17(sans);
  for (const base of [MODE, REFUS])
    await assert.rejects(sans.MESURES[`${base}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("carnet : les scénarios jouent les modes, et un seul témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("carnet"), [MODE, "agent-fil", REFUS]);
  assert.deepEqual(modes("temoin-carnet"), ["agent-refus", `${MODE}-temoin`]);
  assert.deepEqual(modes("temoin-carnet-refus"), ["agent-refus", `${REFUS}-temoin`]);
});
