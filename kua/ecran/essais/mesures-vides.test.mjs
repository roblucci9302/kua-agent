// Un parcours qui n'a rien mesuré n'est pas un succès : le banc répond « pas pu vérifier » (sortie 2).
// Usage : node --test kua/ecran/essais/mesures-vides.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

const banc = await import("../mesurer-coque.mjs");

for (const [nom, resultats, sortie] of [["aucune mesure", [], 2], ["tout bon", [true, true], 0], ["un écart", [true, false], 1]]) {
  test(`sortie du banc, ${nom}`, () => {
    const dit = [];
    assert.equal(banc.sortieMesures?.(resultats, (ligne) => dit.push(ligne)), sortie);
    assert.equal(dit.some((ligne) => ligne.startsWith("erreur : aucune mesure")), resultats.length === 0);
  });
}
