// Un fichier d'essais que la suite ne joue pas ne prouve rien, et personne ne le voit : ici, il la rend rouge.
// Usage : node --test kua/essais/aucun-oublie.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const lire = (chemin) => readFileSync(join(RACINE, chemin), "utf8");
/** Un commentaire, en début ou en fin de ligne, ne joue rien. */
const sansCommentaires = (texte) => texte.split("\n").map((ligne) => ligne.replace(/(^|\s)#.*$/, "")).join("\n");
const SUITE = sansCommentaires([".github/workflows/kua-essais.yml", "kua/essais-mac.sh"].map(lire).join("\n"));

// Le cœur et le moteur citent leurs essais de la même façon (« ./test/kua/… ») : chacun ne compte que dans ses listes.
const LISTE_DU_COEUR = /^ *ESSAIS_COEUR: >-\n(?: +\.\/\S.*\n)+/m;
const COEUR = LISTE_DU_COEUR.exec(SUITE)?.[0] ?? "";
const HORS_COEUR = SUITE.replace(LISTE_DU_COEUR, "");

/** `solutions/` porte des projets d'exemple : leurs essais sont joués par ceux des juges. */
const essaisDe = (dossier) =>
  readdirSync(join(RACINE, dossier), { recursive: true }).filter((nom) => /\.test\.(ts|tsx|mjs)$/.test(nom) && !nom.startsWith("solutions/"));
/** Le chemin entier, suivi d'une fin de mot : « limite.test.ts » ne vaut pas pour « sans-limite.test.ts ». */
const oublies = (noms, prefixe, suite = SUITE) => {
  const joues = new Set(suite.split(/[\s"'()=]+/));
  return noms.filter((nom) => !joues.has(`${prefixe}/${nom}`));
};

test("la garde voit un fichier absent de la suite, ou seulement cité en commentaire", () => {
  const suite = sansCommentaires("  ./test/kua/a.test.ts # ./test/kua/c.test.ts\n  # ./test/kua/b.test.ts\n  ./test/kua/sans-c.test.ts");
  assert.deepEqual(oublies(["a.test.ts", "b.test.ts", "c.test.ts"], "./test/kua", suite), ["b.test.ts", "c.test.ts"]);
});

for (const [dossier, prefixe, suite] of [
  ["packages/opencode/test/kua", "./test/kua", HORS_COEUR],
  ["packages/core/test/kua", "./test/kua", COEUR],
  ["kua/vrai-modele/essais", "kua/vrai-modele/essais", SUITE],
  ["kua/qualite/relecture/essais", "kua/qualite/relecture/essais", SUITE],
  ["kua/banc-public/essais", "./essais", SUITE],
  ["kua/completion/essais", "./essais", SUITE],
])
  test(`tout fichier d'essais de ${dossier} est joué par la suite`, () => {
    const noms = essaisDe(dossier);
    assert.ok(noms.length > 0, `aucun essai trouvé dans ${dossier}`);
    assert.deepEqual(oublies(noms, prefixe, suite), []);
  });
