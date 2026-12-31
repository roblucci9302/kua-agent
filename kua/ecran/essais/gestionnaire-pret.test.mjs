// kua_change: essai de Kua. Le banc n'écrit dans le gestionnaire d'agents qu'une fois la zone de saisie reliée au moteur.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attendreGestionnaire } from "../mesurer-coque.mjs";

// Un panneau joué : le bouton est prêt d'emblée, la zone de saisie après `lectures` lectures.
function panneau({ bouton = true, lectures = 0 }) {
  let lues = 0;
  const lire = (expression) => (expression.includes("am-split-arrow") ? bouton : lues++ >= lectures);
  const attendreQue = async (client, expression) => {
    for (let essai = 0; essai < 5; essai += 1) if (await client.evaluer(expression)) return true;
    return false;
  };
  return { client: { evaluer: async (expression) => lire(expression) }, attendreQue, lues: () => lues };
}

test("attend la zone de saisie, prête après le bouton", async () => {
  const p = panneau({ lectures: 3 });
  assert.equal(await attendreGestionnaire(p.client, p.attendreQue), "ouvert");
  assert.equal(p.lues(), 4);
});

test("dit ce qui manque : le bouton, ou la zone de saisie", async () => {
  const sans = panneau({ bouton: false });
  assert.equal(await attendreGestionnaire(sans.client, sans.attendreQue), "bouton absent ou désactivé");
  const muette = panneau({ lectures: 99 });
  assert.equal(await attendreGestionnaire(muette.client, muette.attendreQue), "zone de saisie jamais prête");
});
