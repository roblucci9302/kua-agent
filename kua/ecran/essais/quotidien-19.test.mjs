// Un carnet non enregistré, Kua rouvert : ce qui se juge sans Kua.
// Usage : node --test kua/ecran/essais/quotidien-19.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import * as q19 from "../quotidien-19.mjs";

const MODE = "agent-carnet-rouvert";

test("carnet rouvert : le mode et son témoin, sans carte pour modifier", () => {
  for (const [mode, temoin] of [[MODE, false], [`${MODE}-temoin`, true]]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].temoin, temoin);
    assert.equal(banc.MODES_AGENT[mode].moteur.permission.edit, "allow");
  }
});

test("carnet rouvert : une panne pendant le parcours se dit, elle ne passe ni pour un vert ni pour un rouge", async () => {
  const panne = new Error("pas pu vérifier : essai");
  const modes = { MODES: [], MODES_AGENT: {}, MESURES: {} };
  q19.installerQuotidien19({ ...modes, delaiMs: 1, imageDe: async () => {}, ouvrirVueAgent: async () => { throw panne; } });
  await assert.rejects(modes.MESURES[MODE]({}, { etat: {}, espace: {}, modeAgent: { temoin: false }, options: {} }), panne);
});
