// Essais de kua/essais-src.sh : un faux bun rend des journaux préparés, aucun essai de Kilo n'est joué.
// Usage : node --test kua/essais/essais-src.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const OUTIL = join(dirname(fileURLToPath(import.meta.url)), "..", "essais-src.sh");
const racines = [];
after(() => racines.forEach((r) => rmSync(r, { recursive: true, force: true })));

const VERT = { sortie: 0, journal: "(pass) va bien [0.10ms]\n\n 1 pass\n 0 fail\nRan 1 test across 1 file. [5.00ms]\n" };
// Deux essais du même nom en échec, comme dans RootPathContextService.test.ts ; bun les répète dans son bilan.
const ROUGE = { sortie: 1, journal: "(fail) casse [0.10ms]\n(fail) casse [1.20ms]\n(pass) tient [0.10ms]\n\n2 tests failed:\n(fail) casse [0.10ms]\n(fail) casse [1.20ms]\n\n 1 pass\n 2 fail\nRan 3 tests across 1 file. [5.00ms]\n" };
const CONNUS = ["src/b.test.ts > casse", "src/b.test.ts > (bilan) sortie 1, 1 pass, 2 fail, Ran 3 tests"];

function jouer(rouge, connus = CONNUS) {
  const racine = mkdtempSync(join(tmpdir(), "essais-src-"));
  racines.push(racine);
  const outils = join(racine, "outils");
  mkdirSync(join(racine, "ext", "src"), { recursive: true });
  mkdirSync(outils);
  for (const [nom, cas] of [["a", VERT], ["b", rouge]]) {
    writeFileSync(join(racine, "ext", "src", `${nom}.test.ts`), "");
    writeFileSync(join(racine, `${nom}.test.ts.journal`), cas.journal);
    writeFileSync(join(racine, `${nom}.test.ts.sortie`), String(cas.sortie));
  }
  writeFileSync(join(outils, "bun"), `#!/usr/bin/env bash\nF="$(basename "$2")"\ncat "${racine}/$F.journal" >&2\nexit "$(cat "${racine}/$F.sortie")"\n`);
  writeFileSync(join(outils, "timeout"), '#!/usr/bin/env bash\nshift\nexec "$@"\n');
  ["bun", "timeout"].forEach((f) => chmodSync(join(outils, f), 0o755));
  writeFileSync(join(racine, "connus.txt"), `# connus\n${connus.join("\n")}\n`);
  const r = spawnSync("bash", [OUTIL, join(racine, "ext"), join(racine, "connus.txt")], {
    encoding: "utf8", env: { ...process.env, PATH: `${outils}:${process.env.PATH}` },
  });
  return { code: r.status, texte: r.stdout + r.stderr };
}

test("les échecs et le bilan connus : vert", () => {
  const r = jouer(ROUGE);
  assert.equal(r.code, 0, r.texte);
});

test("un fichier déjà rouge arrêté en route, après ses échecs connus : rouge", () => {
  const r = jouer({ sortie: 124, journal: "(fail) casse [0.10ms]\n(fail) casse [1.20ms]\n" });
  assert.equal(r.code, 1, r.texte);
  assert.match(r.texte, /NOUVEL ECHEC src\/b\.test\.ts > \(bilan\) sortie 124, sans bilan/);
});

test("une erreur hors essai en plus des échecs connus : rouge", () => {
  const r = jouer({ sortie: 1, journal: ROUGE.journal.replace(" 2 fail\n", " 2 fail\n 1 error\n") });
  assert.equal(r.code, 1, r.texte);
  assert.match(r.texte, /1 error/);
});

test("un seul de deux échecs du même nom réparé : rouge", () => {
  const r = jouer({ sortie: 1, journal: "(fail) casse [0.10ms]\n\n 2 pass\n 1 fail\nRan 3 tests across 1 file. [5.00ms]\n" });
  assert.equal(r.code, 1, r.texte);
});

test("un nouvel échec est nommé : rouge", () => {
  const r = jouer({ sortie: 1, journal: `(fail) autre [0.10ms]\n${ROUGE.journal}` });
  assert.equal(r.code, 1, r.texte);
  assert.match(r.texte, /NOUVEL ECHEC src\/b\.test\.ts > autre/);
});

test("un fichier connu rouge devenu vert : rouge, la liste est à revoir", () => {
  const r = jouer(VERT);
  assert.equal(r.code, 1, r.texte);
  assert.match(r.texte, /ECHEC DISPARU src\/b\.test\.ts > casse/);
});
