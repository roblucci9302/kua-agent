// Le banc attend le fait qu'une pause espérait. Une pause qui reste est l'objet d'une mesure, et le dit.
// Usage : node --test kua/ecran/essais/pauses.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as calme from "../calme.mjs";
import * as banc from "../mesurer-coque.mjs";

// --- Une lecture posée ---------------------------------------------------------------------------------------------

// Rend les lectures dans l'ordre, la dernière ensuite ; une erreur dans la liste est jetée.
function suite(...lectures) {
  const vu = { lectures: 0 };
  return { vu, lire: async () => {
    const lu = lectures[Math.min(vu.lectures++, lectures.length - 1)];
    if (lu instanceof Error) throw lu;
    return lu;
  } };
}

test("posée : la même lecture deux fois de suite est rendue", async () => {
  const s = suite({ y: 40 }, { y: 12 }, { y: 0 });
  assert.deepEqual(await banc.attendreStable(s.lire, { delaiMs: 5_000 }), { y: 0 });
  assert.equal(s.vu.lectures, 4);
});
test("posée : une lecture stable mais pas encore voulue est attendue", async () => {
  const s = suite("clair", "clair", "clair", "sombre");
  assert.equal(await banc.attendreStable(s.lire, { voulu: (lu) => lu === "sombre", delaiMs: 5_000 }), "sombre");
});
test("posée : au bout du délai, la dernière lecture est rendue pour être jugée", async () => {
  assert.equal(await banc.attendreStable(suite("clair").lire, { voulu: () => false, delaiMs: 500 }), "clair");
});
test("posée : illisible jusqu'au délai est « pas pu vérifier »", async () => {
  await assert.rejects(banc.attendreStable(suite("a", new Error("Target closed")).lire, { delaiMs: 700 }), /pas pu vérifier.*Target closed/);
});

// --- Après l'arrêt de l'application mesurée ------------------------------------------------------------------------

function arret(...restes) {
  let horloge = 0;
  const pauses = [];
  return { pauses, attendre: () => calme.attendreSansRestes({
    restes: () => restes[Math.min(pauses.length, restes.length - 1)], delaiMs: 3_000,
    maintenant: () => horloge, attendre: async (ms) => { horloge += ms; pauses.push(ms); },
  }) };
}

test("arrêt : sans processus restant, aucune attente", async () => {
  const a = arret([]);
  await a.attendre();
  assert.deepEqual(a.pauses, []);
});
test("arrêt : les processus restants sont attendus jusqu'à leur fin, pas au-delà", async () => {
  const a = arret([11, 12], [12], []);
  await a.attendre();
  assert.equal(a.pauses.length, 2);
});
test("arrêt : un processus qui reste est « pas pu vérifier »", async () => {
  await assert.rejects(arret([11]).attendre(), /pas pu vérifier.*1 processus.*3 s/);
});

// --- Quitter Kua comme l'utilisateur ---------------------------------------------------------------------------------

function kuaOuvert(finApres) {
  let horloge = 0;
  const signaux = [];
  const processus = { exitCode: null, signalCode: null, kill: (signal) => signaux.push(signal) };
  const attendre = async (ms) => { horloge += ms; if (horloge >= finApres) processus.exitCode = 0; };
  return { signaux, quitter: () => calme.quitter({ processus, attendre, delaiMs: 3_000, maintenant: () => horloge }) };
}

test("quitter : l'application seule reçoit la demande, une fois, et sa fin est attendue", async () => {
  const k = kuaOuvert(600);
  await k.quitter();
  assert.deepEqual(k.signaux, ["SIGTERM"]);
});
test("quitter : une application qui ne se ferme pas est « pas pu vérifier », jamais tuée ici", async () => {
  const k = kuaOuvert(Infinity);
  await assert.rejects(k.quitter(), /pas pu vérifier.*3 s/);
  assert.deepEqual(k.signaux, ["SIGTERM"]);
});

// --- Les pauses fixes ----------------------------------------------------------------------------------------------

// Attrape le retour d'une durée espérée à la place d'un fait. « PAS_MS » seul est le pas d'une boucle qui guette un fait.
for (const fichier of ["capacites-2.mjs", "verificateurs.mjs", "mesurer-demarrage.mjs"]) {
  test(`pauses : ${fichier} n'en garde que des repos voulus, dits au-dessus`, () => {
    const lignes = readFileSync(new URL(`../${fichier}`, import.meta.url), "utf8").split("\n");
    const muettes = lignes.flatMap((l, i) => (/await attendre\((?!PAS_MS\))/.test(l)
      && !lignes.slice(Math.max(0, i - 3), i).some((avant) => avant.includes("Repos voulu")) ? [`${i + 1} : ${l.trim()}`] : []));
    assert.deepEqual(muettes, []);
  });
}
