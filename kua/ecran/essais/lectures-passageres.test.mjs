// Une lecture ratée n'est ni une absence ni un défaut de l'application : elle est retentée tant que le délai court, puis
// « pas pu vérifier » avec sa raison.
// Usage : node --test kua/ecran/essais/lectures-passageres.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";

const racine = mkdtempSync(join(tmpdir(), "essai-lectures-"));
after(() => rmSync(racine, { recursive: true, force: true }));

// --- L'état du gestionnaire d'agents -------------------------------------------------------------------------------

function projet(contenu) {
  const dossier = mkdtempSync(join(racine, "projet-"));
  const fichier = join(dossier, ".kilo", "agent-manager.json");
  mkdirSync(join(dossier, ".kilo"));
  if (contenu !== undefined) writeFileSync(fichier, contenu);
  return { espace: { dossier }, fichier };
}

test("gestionnaire : un fichier absent est un état vide", async () => {
  assert.deepEqual(await banc.lireGestionnaire(projet().espace, 500), {});
});
test("gestionnaire : un fichier à moitié écrit est relu jusqu'à ce qu'il soit entier", async () => {
  const p = projet('{"worktrees":{"a"');
  setTimeout(() => writeFileSync(p.fichier, '{"worktrees":{"a":{}}}'), 400);
  assert.deepEqual(await banc.lireGestionnaire(p.espace, 5_000), { worktrees: { a: {} } });
});
test("gestionnaire : un fichier resté illisible est « pas pu vérifier », avec son nom et la raison", async () => {
  await assert.rejects(banc.lireGestionnaire(projet('{"worktrees":').espace, 500), /pas pu vérifier.*agent-manager\.json.*JSON/);
});
test("gestionnaire : un dossier à la place du fichier n'est pas un état vide", () => {
  const p = projet();
  mkdirSync(p.fichier);
  assert.throws(() => banc.etatDuGestionnaire(p.espace), /agent-manager\.json.*EISDIR/);
});
