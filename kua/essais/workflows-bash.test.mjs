// Un code de sortie ne se perd pas dans un tuyau : sans « shell: bash », GitHub lance `bash -e` sans `pipefail`, et une
// commande en échec avant un `|` laisse l'étape verte. Chaque workflow de Kua le règle pour toutes ses étapes.
// Usage : node --test kua/essais/workflows-bash.test.mjs
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".github", "workflows");

/** Ce qui laisse un tuyau avaler un échec dans ce workflow ; vide s'il est sûr. */
function fautes(texte) {
  const liste = [];
  if (!/^defaults:\n {2}run:\n {4}shell: bash$/m.test(texte)) liste.push("sans « defaults: run: shell: bash » au niveau du workflow");
  for (const [, shell] of texte.matchAll(/^\s*(?:- )?shell:[ \t]*(.*)$/gm)) if (shell !== "bash") liste.push(`shell « ${shell} »`);
  return liste;
}

const REGLE = "defaults:\n  run:\n    shell: bash\n";

test("le contrôle sait dire non", () => {
  assert.equal(fautes("name: x\njobs: {}\n").length, 1);
  assert.equal(fautes(`jobs:\n  a:\n    ${REGLE}`).length, 1, "un réglage d'un seul travail ne couvre pas les autres");
  assert.deepEqual(fautes(`${REGLE}jobs:\n  a:\n    steps:\n      - shell: sh\n        run: a | b\n`), ["shell « sh »"]);
  assert.deepEqual(fautes(`name: x\n${REGLE}jobs: {}\n`), []);
});

const noms = readdirSync(WORKFLOWS).filter((n) => /^kua-.*\.yml$/.test(n));

test("des workflows de Kua sont bien lus", () => assert.ok(noms.length >= 6, noms.join(", ")));

for (const nom of noms) {
  test(`${nom} : aucun échec avalé par un tuyau`, () => assert.deepEqual(fautes(readFileSync(join(WORKFLOWS, nom), "utf8")), []));
}
