// Quand la carte d'erreur attendue ne vient pas, le banc dit si la demande est seulement revenue dans la saisie : l'envoi
// a alors échoué avant la panne jouée (run 51491818876, où l'écart ne nommait que la carte absente).
// Usage : node --test kua/ecran/essais/demande-revenue.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import * as banc from "../mesurer-coque.mjs";

const QUESTION = "kua-scenario:panne Explique ce code.";

test("demande revenue dans la saisie : un écart qui le dit", () => {
  const lignes = [];
  const ancien = console.log;
  console.log = (l) => lignes.push(l);
  try {
    assert.equal(banc.ligneDemandeRevenue(QUESTION, QUESTION), false);
  } finally {
    console.log = ancien;
  }
  assert.match(lignes[0], /^ÉCART .*envoi .*revenue dans la saisie/);
});

test("saisie vide ou illisible : rien n'est affirmé", () => {
  for (const saisie of ["", undefined, null]) assert.equal(banc.ligneDemandeRevenue(saisie, QUESTION), null, String(saisie));
});
