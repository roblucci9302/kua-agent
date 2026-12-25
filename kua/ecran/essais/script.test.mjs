// Parcours du script de préparation (agent-script, agent-script-tache) : ce qui se juge sans Kua. Le script du banc est
// joué par un vrai `sh`, comme le produit le lance ; les verdicts sur la question et sur le témoin sont purs.
// Usage : node --test kua/ecran/essais/script.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const MODES = ["agent-script", "agent-script-tache"];
const question = (copie) => ({
  titre: "Lancer le script de préparation de ce projet ?",
  detail: `Ce projet fournit un script. Script : .kilo/setup-script\nCopie de travail : ${copie}\n\nSans le script, la copie de travail et la conversation se créent quand même.`,
  boutons: ["Sans le script", "Lancer le script", "Annuler"],
  focus: "Sans le script",
});

test("script : deux modes de refus, l'un par la tâche de l'éditeur", () => {
  for (const mode of MODES) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.ok(banc.MODES_AGENT[mode].moteur, mode);
    assert.ok(MODES_REFUS.includes(mode), mode);
  }
});

test("script : le scénario joue le fil, le refus et les deux modes", () => {
  const fichier = join(dirname(fileURLToPath(import.meta.url)), "..", "scenarios", "script.json");
  const modes = JSON.parse(readFileSync(fichier, "utf8")).etapes.map((e) => e.mode);
  assert.deepEqual(modes, ["agent-fil", "agent-refus", ...MODES]);
});

test("script : joué par sh, le script du banc écrit exactement le témoin attendu", () => {
  const copie = mkdtempSync(join(tmpdir(), "kua-banc-script-"));
  try {
    const chemin = "/projet/.kilo/setup-script";
    execFileSync("sh", ["-c", banc.SCRIPT_BANC, chemin], { cwd: copie, env: { PATH: process.env.PATH, HOME: "/maison" } });
    const ecrit = readFileSync(join(copie, banc.TEMOIN_SCRIPT), "utf8");
    assert.equal(ecrit, banc.temoinAttendu(chemin, "/maison"));
    for (const morceau of ["${file}", "été", "« cité »", '"droit"', "\n\n", `zero=${chemin}`]) assert.ok(ecrit.includes(morceau), morceau);
    assert.ok(!banc.SCRIPT_CHANGE.includes(banc.SCRIPT_BANC));
  } finally {
    rmSync(copie, { recursive: true, force: true });
  }
});

test("script : la question conforme passe ; focus sur « Lancer » ou détail sans la copie, non", () => {
  const conforme = question("copie-1");
  assert.ok(banc.lignesQuestion(conforme, "a", "copie-1").every(Boolean));
  assert.ok(!banc.lignesQuestion({ ...conforme, focus: "Lancer le script" }, "a", "copie-1").every(Boolean));
  // Sans focus, la ligne n'est pas jugée : elle ne passe pas au vert.
  assert.equal(banc.lignesQuestion({ ...conforme, focus: "" }, "a", "copie-1").length, banc.lignesQuestion(conforme, "a", "copie-1").length - 1);
  assert.ok(!banc.lignesQuestion(conforme, "a", "copie-2").every(Boolean));
  assert.ok(!banc.lignesQuestion({ ...conforme, boutons: ["Sans le script"] }, "a", "copie-1").every(Boolean));
});
