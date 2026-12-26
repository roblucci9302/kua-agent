// kua/compter-essais.sh exige le nombre exact d'essais, et dit dans quel sens il est faux.
// Usage : node --test kua/essais/compter-essais.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "compter-essais.sh");
const racine = mkdtempSync(join(tmpdir(), "essai-compter-"));
after(() => rmSync(racine, { recursive: true, force: true }));
const journal = join(racine, "journal.txt");
writeFileSync(journal, "(pass) kua essai > un\n(pass) kua essai > deux\n\n2 pass\nRan 2 tests across 1 file.\n");

const compter = (attendus) => spawnSync("bash", [SCRIPT, journal, "1"], { input: `kua essai >=${attendus}\n`, encoding: "utf8" });

test("le nombre exact passe", () => assert.equal(compter(2).status, 0));

for (const [attendus, sens] of [[3, "pas assez"], [1, "trop"]]) {
  test(`${sens} d'essais : refusé, et dit ainsi`, () => {
    const r = compter(attendus);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`::error::.*kua essai.* : ${sens} d'essais lus \\(2 au lieu de ${attendus}\\)`));
  });
}
