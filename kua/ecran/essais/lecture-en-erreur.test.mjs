// Une lecture en erreur n'est pas une absence : le banc dit « pas pu vérifier », jamais « absent ».
// Usage : node --test kua/ecran/essais/lecture-en-erreur.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";

const PANNE = new Error("Inspected target navigated or closed\n    at x");
// Trois lectures au moins tiennent dans ce délai (une toutes les 300 ms).
const DELAI_MS = 1_500;
const racine = mkdtempSync(join(tmpdir(), "essai-lecture-"));
after(() => rmSync(racine, { recursive: true, force: true }));

// Rend les lectures dans l'ordre, la dernière répétée.
const client = (...lectures) => ({ evaluer: async () => {
  const lu = lectures.length > 1 ? lectures.shift() : lectures[0];
  if (lu instanceof Error) throw lu;
  return lu;
} });

test("attente : une lecture toujours en erreur est « pas pu vérifier », pas « absent »", async () => {
  await assert.rejects(banc.attendreCondition(client(PANNE), "x", DELAI_MS), /pas pu vérifier.*Inspected target/);
});
test("attente : la dernière lecture en erreur ne laisse rien dire", async () => {
  await assert.rejects(banc.attendreCondition(client(false, PANNE), "x", DELAI_MS), /pas pu vérifier/);
});
test("attente : une panne passagère suivie d'une vraie lecture donne « absent »", async () => {
  assert.equal(await banc.attendreCondition(client(PANNE, false), "x", DELAI_MS), false);
});
test("attente : une panne passagère suivie du fait donne « présent »", async () => {
  assert.equal(await banc.attendreCondition(client(PANNE, true), "x", DELAI_MS), true);
});

const JOURNAUX = [["du faux modèle", "journalFaux", "lireJournalFaux"], ["de la passerelle", "journalPasserelle", "lireJournalPasserelle"]];
let rang = 0;
function lire(cle, fonction, contenu) {
  const chemin = join(racine, `journal-${++rang}`);
  if (contenu === null) mkdirSync(chemin);
  else if (contenu !== undefined) writeFileSync(chemin, contenu);
  return banc[fonction]({ [cle]: chemin });
}

for (const [nom, cle, fonction] of JOURNAUX) {
  test(`journal ${nom} : pas encore écrit, il est vide`, () => assert.deepEqual(lire(cle, fonction, undefined), []));
  test(`journal ${nom} : la ligne en cours d'écriture attend la lecture suivante`, () => {
    assert.deepEqual(lire(cle, fonction, '{"n":1}\n{"n":'), [{ n: 1 }]);
  });
  test(`journal ${nom} : illisible n'est pas « aucune demande »`, () => {
    assert.throws(() => lire(cle, fonction, null), /pas pu vérifier/);
  });
  test(`journal ${nom} : une ligne abîmée n'est pas « aucune demande »`, () => {
    assert.throws(() => lire(cle, fonction, '{"n":1}\n{abîmée\n'), /pas pu vérifier/);
  });
}
