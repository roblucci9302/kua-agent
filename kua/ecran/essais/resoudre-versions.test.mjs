// Essais de kua/ecran/resoudre-versions.mjs : la lecture des runs est remplacée, aucun réseau.
import assert from "node:assert/strict";
import { test } from "node:test";

import { resoudre } from "../resoudre-versions.mjs";

const A = "a".repeat(40);
const E = "e".repeat(40);
const RUNS = {
  "roblucci9302/kua 42": { conclusion: "success", path: ".github/workflows/kua-macos.yml", head_sha: E },
  "roblucci9302/kua-agent 43": { conclusion: "success", path: ".github/workflows/kua-extension.yml", head_sha: A },
};
const lire = (runs = RUNS) => (depot, run) => runs[`${depot} ${run}`] ?? assert.fail(`run inattendu : ${depot} ${run}`);

test("les deux runs sont résolus en commits", () => {
  assert.deepEqual(resoudre({ editeur_run: 42, extension_run: 43 }, lire()), { editeur_run: 42, extension_run: 43, agent: A, editeur: E });
});

test("extension_commit : aucun run d'extension demandé", () => {
  assert.deepEqual(resoudre({ editeur_run: 42, extension_commit: A }, lire()), { editeur_run: 42, extension_commit: A, agent: A, editeur: E });
});

for (const [nom, notes, runs] of [
  ["run d'un autre workflow", { editeur_run: 42, extension_run: 43 }, { ...RUNS, "roblucci9302/kua-agent 43": { ...RUNS["roblucci9302/kua-agent 43"], path: ".github/workflows/x.yml" } }],
  ["run échoué", { editeur_run: 42, extension_run: 43 }, { ...RUNS, "roblucci9302/kua-agent 43": { ...RUNS["roblucci9302/kua-agent 43"], conclusion: "failure" } }],
  ["commit illisible", { editeur_run: 42, extension_run: 43 }, { ...RUNS, "roblucci9302/kua-agent 43": { ...RUNS["roblucci9302/kua-agent 43"], head_sha: "main" } }],
  ["numéro de run qui n'en est pas un", { editeur_run: 42, extension_run: "43/../1" }, RUNS],
  ["API qui refuse", { editeur_run: 42, extension_run: 43 }, { ...RUNS, get "roblucci9302/kua-agent 43"() { throw new Error("404"); } }],
]) {
  test(`${nom} : version de l'agent non établie, celle de l'éditeur gardée`, () => {
    const lues = resoudre(notes, lire(runs));
    assert.equal(lues.agent, null);
    assert.equal(lues.editeur, E);
  });
}
