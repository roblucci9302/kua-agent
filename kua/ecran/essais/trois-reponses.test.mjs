// Trois réponses : un ÉCART constaté l'emporte sur « pas pu vérifier », qui l'emporte sur OK. Et une lecture en erreur
// reste « pas pu vérifier » partout où le banc lit.
// Usage : node --test kua/ecran/essais/trois-reponses.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";

const racine = mkdtempSync(join(tmpdir(), "essai-trois-"));
after(() => rmSync(racine, { recursive: true, force: true }));
const PANNE = new Error("Target closed");
const enPanne = { evaluer: async () => { throw PANNE; } };
const muet = () => new Promise(() => {});
const duree = async (geste) => { const depart = Date.now(); const rendu = await geste(); return [rendu, Date.now() - depart]; };
const taire = () => {};

// --- La sortie -----------------------------------------------------------------------------------------------------

// En premier : aucun ÉCART n'a encore été constaté dans ce processus.
test("sortie : une erreur sans ÉCART constaté est « pas pu vérifier »", () => {
  assert.equal(banc.sortieSurErreur(PANNE, taire), 2);
});
test("sortie : ÉCART, puis « pas pu vérifier », puis OK", () => {
  assert.equal(banc.sortieMesures([true], taire, "image non prise"), 2);
  assert.equal(banc.sortieMesures([true, false], taire, "image non prise"), 1);
  assert.equal(banc.sortieMesures([true], taire, null), 0);
  assert.equal(banc.sortieMesures([], taire, "image non prise"), 2);
});
for (const [nom, resultats, manque, sortie] of [
  ["rien ne manque, tout est bon", [true], null, 0],
  ["l'image manque, tout est bon", [true], "la vue de l'agent", 2],
  ["l'image manque, un écart", [true, false], "la vue de l'agent", 1],
]) {
  test(`fin de séance : ${nom}`, async () => {
    const prises = [];
    const rendu = await banc.conclureSeance({ client: {} }, { capture: "x.png" }, resultats,
      { agent: true, attendreImage: async () => manque, prendre: async (_client, fichier) => prises.push(fichier) });
    assert.equal(rendu, sortie);
    assert.deepEqual(prises, ["x.png"]);
  });
}
test("fin de séance : une image qui ne se prend pas n'efface pas un écart, et n'est pas un succès", async () => {
  const finir = (resultats) => banc.conclureSeance({ client: {} }, { capture: "x.png" }, resultats,
    { agent: true, attendreImage: async () => null, prendre: async () => { throw PANNE; } });
  assert.equal(await finir([false]), 1);
  assert.equal(await finir([true]), 2);
});
test("sortie : une erreur après un ÉCART constaté reste un ÉCART", () => {
  banc.lignesQuestion({ titre: "autre", boutons: [] }, "essai", "copie");
  assert.equal(banc.sortieSurErreur(PANNE, taire), 1);
});

// --- Une étape de connexion ----------------------------------------------------------------------------------------

const contexte = () => ({ etat: { clientAgent: { evaluer: async () => null } }, espace: { journalPasserelle: join(racine, "absent") } });

test("étape : « pas pu vérifier » remonte tel quel, sans devenir un écart", async () => {
  const lire = () => banc.lireJournalFaux({ journalFaux: racine });
  await assert.rejects(banc.tenter(() => banc.franchir(contexte(), "lire", "lu", lire)), /pas pu vérifier/);
});
test("étape : une étape manquée reste un écart qui arrête le parcours", async () => {
  assert.equal(await banc.tenter(() => banc.franchir(contexte(), "lire", "lu", () => { throw new Error("introuvable"); })), false);
});

// --- Avant la capture ----------------------------------------------------------------------------------------------

const atelier = { evaluer: async (expression) => !expression.includes("auxiliarybar") };
const capture = (etat, delaiMs = 900) => banc.attendreAvantCapture(etat, 1, { delaiMs, agent: true });

test("capture : la limite totale est de 40 s, comme la pause qu'elle remplace", () => assert.equal(banc.DELAI_AVANT_CAPTURE_MS, 40_000));
test("capture : une vue de l'agent illisible n'est pas immobile", async () => {
  assert.match(await capture({ client: atelier, clientAgent: enPanne }), /vue de l'agent/);
});
test("capture : une vue de l'agent muette n'est pas immobile", async () => {
  assert.match(await capture({ client: atelier, clientAgent: { evaluer: muet } }, 1_500), /vue de l'agent/);
});
test("capture : un écran en erreur est ce qui manque, pas une erreur qui efface le reste", async () => {
  assert.match(await capture({ client: enPanne, clientAgent: null }), /Target closed/);
});
test("capture : un écran muet ne retient pas le banc au-delà de la limite", async () => {
  const [manque, ms] = await duree(() => capture({ client: { evaluer: muet }, clientAgent: null }, 500));
  assert.match(manque, /pas répondu/);
  assert.ok(ms < 3_000, `${ms} ms`);
});
test("capture : la vue qu'on ferme soi-même est oubliée", () => {
  let fermee = false;
  const etat = { clientAgent: { fermer: () => { fermee = true; } } };
  banc.fermerVueAgent(etat);
  assert.equal(fermee, true);
  assert.equal(etat.clientAgent, null);
});

// --- Les autres lectures -------------------------------------------------------------------------------------------

test("valeur attendue : une lecture toujours en erreur est « pas pu vérifier »", async () => {
  await assert.rejects(banc.attendreValeur(() => { throw PANNE; }, 700), /pas pu vérifier/);
});
test("valeur attendue : la valeur venue après une panne est rendue, et une absence lue reste une absence", async () => {
  let lectures = 0;
  assert.equal(await banc.attendreValeur(() => { if (++lectures === 1) throw PANNE; return "là"; }, 2_000), "là");
  assert.equal(await banc.attendreValeur(() => 0, 500), null);
});
test("textes de l'écran : une lecture en erreur ne rend pas « aucun texte »", async () => {
  await assert.rejects(banc.releverTextes(enPanne, "essai", "body"), /Target closed/);
});
test("isolement : un journal illisible est « pas pu vérifier », pas un écart", () => {
  assert.throws(() => banc.verifierIsolement({ journalFaux: racine }, []), /pas pu vérifier/);
});
