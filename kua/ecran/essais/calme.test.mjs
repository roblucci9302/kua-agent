// La machine est calmée avant une mesure de démarrage (kua/ecran/calme.mjs), sauf là où son indexation est ce qu'on mesure.
// Usage : node --test kua/ecran/essais/calme.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

async function jouer(preparation, occupations) {
  const { calmer } = await import("../calme.mjs");
  const gestes = [];
  let horloge = 0;
  await calmer({
    preparation,
    maintenant: () => horloge,
    occupation: async () => { horloge += 6_000; gestes.push("relevé"); return occupations.length > 1 ? occupations.shift() : occupations[0]; },
    couper: () => gestes.push("indexation coupée"),
    attendre: async (ms) => { horloge += ms; gestes.push(`pause ${ms}`); },
    noter: () => {},
    dire: (texte) => gestes.push(texte),
  });
  return gestes;
}

test("calme : l'indexation coupée, on relève jusqu'au repos", async () => {
  assert.deepEqual(await jouer("sans", [3, 2, 0.2]), ["relevé", "indexation coupée", "relevé", "relevé"]);
});
test("calme : un repos jamais venu est dit, au bout de la limite", async () => {
  const gestes = await jouer("sans", [3]);
  assert.match(gestes.at(-1), /toujours occupée après 120 s/);
  assert.ok(gestes.length < 30, gestes.join(" | "));
});
test("calme : quand l'indexation est mesurée, elle n'est ni coupée ni attendue ; seule la décompression retombe", async () => {
  assert.deepEqual(await jouer("indexation", [3]), ["pause 30000", "relevé"]);
});
