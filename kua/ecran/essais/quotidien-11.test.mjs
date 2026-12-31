// « Créer une demande de fusion » : ce qui se juge sans Kua. La création chez le faux `gh`, puis le parcours.
// Usage : node --test kua/ecran/essais/quotidien-11.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import * as q10 from "../quotidien-10.mjs";

function monter(t) {
  const racine = mkdtempSync(join(tmpdir(), "kua-q11-"));
  t.after(() => rmSync(racine, { recursive: true, force: true }));
  const depot = join(racine, "projet");
  mkdirSync(depot);
  const git = (...args) => execFileSync("git", ["-C", depot, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "copie");
  git("-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc", "commit", "-q", "--allow-empty", "-m", "x");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const faux = q10.poserFauxGh(racine);
  const gh = (...args) => spawnSync(join(faux.bin, "gh"), args, { cwd: depot, encoding: "utf8" });
  return { faux, gh, tete: git("rev-parse", "HEAD") };
}
const creation = (base) => ["pr", "create", "--base", base, "--title", "T", "--body-file", "/dev/null"];
const vue = (gh) => gh("pr", "view", "copie", "--json", "number,state,headRefOid,baseRefOid");

test("faux gh : « pr create » enregistre la demande de la branche courante et rend son adresse, une seule fois", (t) => {
  const { gh, tete } = monter(t);
  assert.equal(vue(gh).status, 1);
  const creee = gh(...creation("main"));
  assert.equal(creee.status, 0, creee.stderr);
  assert.equal(creee.stdout.trim(), q10.DEMANDE.url);
  const lue = JSON.parse(vue(gh).stdout);
  assert.deepEqual([lue.number, lue.state, lue.headRefOid, lue.baseRefOid], [q10.DEMANDE.numero, "OPEN", tete, tete]);
  assert.equal(gh(...creation("main")).status, 1);
});

test("faux gh : « pr create » refuse une base absente ou inconnue du dépôt distant", (t) => {
  const { gh } = monter(t);
  for (const args of [["pr", "create", "--title", "T"], creation("ailleurs")]) {
    const refus = gh(...args);
    assert.equal(refus.status, 1, args.join(" "));
    assert.match(refus.stderr, /base absente/);
  }
  assert.equal(vue(gh).status, 1);
});

test("faux gh : le témoin accepte la création et n'enregistre rien", (t) => {
  const { faux, gh } = monter(t);
  faux.perdreLesCreations();
  assert.equal(gh(...creation("main")).status, 0);
  assert.equal(vue(gh).status, 1);
  assert.deepEqual(faux.journal().map((l) => [l.args[1], l.code]), [["create", 0], ["view", 1]]);
});
