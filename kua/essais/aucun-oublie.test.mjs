// Un fichier d'essais que la suite ne joue pas ne prouve rien, et personne ne le voit : ici, il la rend rouge.
// Usage : node --test kua/essais/aucun-oublie.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const lire = (chemin) => readFileSync(join(RACINE, chemin), "utf8");
const sansCommentaires = (texte) => texte.split("\n").filter((ligne) => !ligne.trim().startsWith("#")).join("\n");
const SUITE = sansCommentaires([".github/workflows/kua-essais.yml", "kua/essais-mac.sh"].map(lire).join("\n"));

/** `solutions/` porte des projets d'exemple : leurs essais sont joués par ceux des juges. */
const essaisDe = (dossier) =>
  readdirSync(join(RACINE, dossier), { recursive: true }).filter((nom) => /\.test\.(ts|tsx|mjs)$/.test(nom) && !nom.startsWith("solutions/"));
/** Le chemin entier, suivi d'une fin de mot : « limite.test.ts » ne vaut pas pour « sans-limite.test.ts ». */
const oublies = (noms, prefixe, suite = SUITE) => {
  const joues = new Set(suite.split(/[\s"'()=]+/));
  return noms.filter((nom) => !joues.has(`${prefixe}/${nom}`));
};

test("la garde voit un fichier absent de la suite, ou seulement cité en commentaire", () => {
  const suite = sansCommentaires("  ./test/kua/a.test.ts\n  # ./test/kua/b.test.ts\n  ./test/kua/sans-c.test.ts");
  assert.deepEqual(oublies(["a.test.ts", "b.test.ts", "c.test.ts"], "./test/kua", suite), ["b.test.ts", "c.test.ts"]);
});

for (const [dossier, prefixe] of [["packages/opencode/test/kua", "./test/kua"], ["kua/vrai-modele/essais", "kua/vrai-modele/essais"]])
  test(`tout fichier d'essais de ${dossier} est joué par la suite`, () => {
    const noms = essaisDe(dossier);
    assert.ok(noms.length > 0, `aucun essai trouvé dans ${dossier}`);
    assert.deepEqual(oublies(noms, prefixe), []);
  });
