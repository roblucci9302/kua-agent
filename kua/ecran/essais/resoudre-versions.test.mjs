// Essais de kua/ecran/resoudre-versions.mjs : la lecture des runs est remplacée, aucun réseau.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { resoudre } from "../resoudre-versions.mjs";

const A = "a".repeat(40);
const E = "e".repeat(40);
const RECETTE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".github", "workflows", "kua-editeur.yml");
// L'éditeur se construit dans le dépôt de l'agent : head_sha n'y est pas son commit, le nom du run le porte.
const EDITEUR = { conclusion: "success", path: ".github/workflows/kua-editeur.yml", head_branch: "kua", event: "workflow_dispatch", head_sha: "c".repeat(40), display_title: `Kua - editeur ${E}` };
const EXTENSION = { conclusion: "success", path: ".github/workflows/kua-extension.yml", head_branch: "feature/essai", event: "workflow_dispatch", head_sha: A, display_title: "Kua - extension" };
const RUNS = { "roblucci9302/kua-agent 42": EDITEUR, "roblucci9302/kua-agent 43": EXTENSION };
const lire = (runs = RUNS) => (depot, run) => runs[`${depot} ${run}`] ?? assert.fail(`run inattendu : ${depot} ${run}`);

test("les deux runs sont résolus en commits", () => {
  assert.deepEqual(resoudre({ editeur_run: 42, extension_run: 43 }, lire()), { editeur_run: 42, extension_run: 43, agent: A, editeur: E });
});

test("extension_commit : aucun run d'extension demandé", () => {
  assert.deepEqual(resoudre({ editeur_run: 42, extension_commit: A }, lire()), { editeur_run: 42, extension_commit: A, agent: A, editeur: E });
});

test("le nom attendu est bien celui que kua-editeur.yml donne à ses runs", () => {
  const modele = /^run-name: (.*)$/m.exec(readFileSync(RECETTE, "utf8"))?.[1];
  assert.ok(modele?.includes("${{ inputs.commit }}"), modele);
  const runs = { ...RUNS, "roblucci9302/kua-agent 42": { ...EDITEUR, display_title: modele.replace("${{ inputs.commit }}", E) } };
  assert.equal(resoudre({ editeur_run: 42, extension_run: 43 }, lire(runs)).editeur, E);
});

test("run d'éditeur d'un autre commit : c'est ce commit-là qui est rendu, jamais celui du dépôt de l'agent", () => {
  const autre = "b".repeat(40);
  const runs = { ...RUNS, "roblucci9302/kua-agent 42": { ...EDITEUR, display_title: `Kua - editeur ${autre}` } };
  assert.equal(resoudre({ editeur_run: 42, extension_run: 43 }, lire(runs)).editeur, autre);
});

for (const [nom, notes, runs] of [
  ["run d'un autre workflow", { editeur_run: 42, extension_run: 43 }, { ...RUNS, "roblucci9302/kua-agent 43": { ...EXTENSION, path: ".github/workflows/x.yml" } }],
  ["run échoué", { editeur_run: 42, extension_run: 43 }, { ...RUNS, "roblucci9302/kua-agent 43": { ...EXTENSION, conclusion: "failure" } }],
  // Une demande de fusion venue d'une copie peut changer kua-extension.yml, et son extension serait assemblée sur kua.
  ["demande de fusion", { editeur_run: 42, extension_run: 43 }, { ...RUNS, "roblucci9302/kua-agent 43": { ...EXTENSION, event: "pull_request" } }],
  ["commit illisible", { editeur_run: 42, extension_run: 43 }, { ...RUNS, "roblucci9302/kua-agent 43": { ...EXTENSION, head_sha: "main" } }],
  ["numéro de run qui n'en est pas un", { editeur_run: 42, extension_run: "43/../1" }, RUNS],
  ["API qui refuse", { editeur_run: 42, extension_run: 43 }, { ...RUNS, get "roblucci9302/kua-agent 43"() { throw new Error("404"); } }],
]) {
  test(`${nom} : version de l'agent non établie, celle de l'éditeur gardée`, () => {
    const lues = resoudre(notes, lire(runs));
    assert.equal(lues.agent, null);
    assert.equal(lues.editeur, E);
  });
}

for (const [nom, ecart] of [
  ["nom sans commit complet", { display_title: `Kua - editeur ${E.slice(0, 10)}` }],
  ["nom d'une branche", { display_title: "Kua - editeur kua" }],
  ["nom avec autre chose après le commit", { display_title: `Kua - editeur ${E} ${A}` }],
  ["nom avec autre chose avant", { display_title: `x Kua - editeur ${E}` }],
  ["nom sur deux lignes", { display_title: `Kua - editeur ${E}\n` }],
  ["nom absent", { display_title: null }],
  ["autre branche que kua", { head_branch: "feature/essai" }],
  // Une demande de fusion venue d'une copie, dont la branche s'appelle kua, choisit son workflow et son nom.
  ["demande de fusion d'une branche nommée kua", { event: "pull_request" }],
  ["run échoué", { conclusion: "failure" }],
  ["run pas fini", { conclusion: null }],
  ["run d'un autre workflow", { path: ".github/workflows/kua-extension.yml" }],
]) {
  test(`éditeur, ${nom} : version non établie, celle de l'agent gardée`, () => {
    const lues = resoudre({ editeur_run: 42, extension_run: 43 }, lire({ ...RUNS, "roblucci9302/kua-agent 42": { ...EDITEUR, ...ecart } }));
    assert.equal(lues.editeur, null);
    assert.equal(lues.agent, A);
  });
}

test("éditeur, API qui refuse : version non établie", () => {
  const lues = resoudre({ editeur_run: 42, extension_run: 43 }, lire({ ...RUNS, get "roblucci9302/kua-agent 42"() { throw new Error("404"); } }));
  assert.equal(lues.editeur, null);
});
