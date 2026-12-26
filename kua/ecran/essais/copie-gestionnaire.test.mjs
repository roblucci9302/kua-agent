// Le mode agent-copie-gestionnaire du banc : connu du vérificateur, dans les délais, sur un projet git neuf.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { DELAI_GARDE_MS } from "../verifier-ecran.mjs";

const MODE = "agent-copie-gestionnaire";

test("le mode de la copie dans la fenêtre à plusieurs agents est joué par le banc, dans les délais", () => {
  assert.ok(banc.MODES.includes(MODE));
  assert.equal(banc.MODES_AGENT[MODE].langue, "fr");
  assert.ok(banc.MODES_AGENT[MODE].delaiMs + 30_000 <= DELAI_GARDE_MS);
});

test("son projet est un dépôt git avec un premier commit (le gestionnaire l'exige pour les copies de travail)", () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-copie-gestionnaire-"));
  try {
    writeFileSync(join(dossier, "exemple.ts"), "export const un = 1;\n");
    banc.MODES_AGENT[MODE].preparer({ dossier });
    assert.equal(execFileSync("git", ["-C", dossier, "log", "--format=%s"], { encoding: "utf8" }).trim(), "départ");
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});
