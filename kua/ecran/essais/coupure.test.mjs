// Une réponse coupée en pleine phrase : ce que le banc accepte et refuse dans le fil.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MODES, lignesCoupure } from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const scenario = { debut: "Je commence par lire ce code, et je", reponse: "Suite du faux modèle après la coupure." };
const juger = (textes) => lignesCoupure(textes, scenario);

test("le début reste et la suite arrive, en un ou deux blocs", () => {
  assert.deepEqual(juger([scenario.debut, scenario.reponse]), [true, true]);
  assert.deepEqual(juger([`${scenario.debut} ${scenario.reponse}`]), [true, true]);
});

test("un arrêt en pleine phrase, un début effacé, un texte en double ou un fil illisible sont refusés", () => {
  assert.deepEqual(juger([scenario.debut]), [true, false]);
  assert.deepEqual(juger([scenario.reponse]), [false, true]);
  assert.deepEqual(juger([scenario.debut, scenario.debut, scenario.reponse]), [false, true]);
  assert.deepEqual(juger([scenario.reponse, scenario.debut]), [true, false]);
  assert.deepEqual(juger(null), [false, false]);
});

test("le mode est connu, compte comme une panne, et dit les mêmes textes que le faux modèle", () => {
  assert.ok(MODES.includes("agent-coupure") && MODES_REFUS.includes("agent-coupure"));
  const faux = readFileSync(new URL("../../observer/faux_modele.py", import.meta.url), "utf8");
  for (const texte of Object.values(scenario)) assert.ok(faux.includes(`"${texte}"`), texte);
});
