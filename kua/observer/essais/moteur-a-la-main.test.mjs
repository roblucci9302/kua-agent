// Essais de kua/observer/moteur-a-la-main.mjs, sans Kua ni réseau : un faux exécutable à la place du moteur.
// Lancement : node --test kua/observer/essais/moteur-a-la-main.test.mjs
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { environnement, jugerALaMain, lancerALaMain, reglages, REPONSE } from "../moteur-a-la-main.mjs";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

/** Joue `corps` (bash) à la place du moteur d'une application jetable ; `corps` absent : pas d'exécutable. */
async function jouer(corps, borneMs) {
  const racine = mkdtempSync(join(tmpdir(), "kua-coque-"));
  try {
    const app = join(racine, "Kua.app");
    const bin = join(app, "Contents/Resources/app/extensions/kua.agent/bin");
    mkdirSync(bin, { recursive: true });
    if (corps) {
      writeFileSync(join(bin, "kua"), `#!/bin/bash\n${corps}\n`);
      chmodSync(join(bin, "kua"), 0o755);
    }
    return await lancerALaMain({ app, dossier: join(racine, "main"), port: 4100, borneMs });
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
}
const VU = { recues: 1, releve: true };

test("aucune coupure n'est posée dans l'environnement, qui porte la marque de la séance", () => {
  const env = environnement("/tmp/kua-coque-AbC123/main");
  const coupures = Object.keys(JSON.parse(lire("../../banc-public/coupures.json")).environnement);
  assert.deepEqual(Object.keys(env).filter((nom) => coupures.includes(nom)), []);
  assert.deepEqual(Object.keys(env).filter((nom) => /^(KILO|KUA|EVENT)_/.test(nom)), ["KILO_TEST_HOME"]);
  const [, marque] = /^MARQUE = re\.compile\(r"(.+)"\)$/m.exec(lire("../echantillonneur.py"));
  assert.match(Object.entries(env).map(([nom, valeur]) => `${nom}=${valeur}`).join(" "), new RegExp(marque));
});

test("la réponse attendue est celle du faux modèle, joint sur cette machine", () => {
  assert.ok(lire("../faux_modele.py").includes(`TEXTE_SCENARIO = "${REPONSE}"`));
  assert.equal(reglages(4100).provider.banc.options.baseURL, "http://127.0.0.1:4100/v1");
});

test("le moteur reçoit cet environnement et lui seul, ses réglages et sa demande ; il répond", async () => {
  process.env.KILO_API_URL = "https://ailleurs.invalid";
  try {
    const rendu = await jouer(`env; pwd; echo "$*"; cat "$XDG_CONFIG_HOME/kua/kilo.jsonc"; echo "${REPONSE}"`);
    assert.doesNotMatch(rendu.sortie, /ailleurs\.invalid/);
    assert.match(rendu.sortie, /\/main\/projet\n/);
    assert.match(rendu.sortie, /run --model banc\/banc-modele kua-scenario:texte /);
    assert.match(rendu.sortie, /127\.0\.0\.1:4100/);
    assert.deepEqual(jugerALaMain(rendu, VU).ok, true);
  } finally {
    delete process.env.KILO_API_URL;
  }
});

test("un moteur en échec, muet, absent ou sans fin n'est jamais tenu pour bon", async () => {
  const refuse = async (motif, ...args) => {
    const { ok, detail } = jugerALaMain(await jouer(...args), VU);
    assert.equal(ok, false);
    assert.match(detail, motif);
  };
  await refuse(/code de sortie : 3/, `echo "${REPONSE}"; exit 3`);
  await refuse(/la réponse n'est pas affichée/, "true");
  await refuse(/code de sortie : aucun/, undefined);
  await refuse(/pas fini/, `echo "${REPONSE}"; exec sleep 60`, 500);
});

test("une réponse sans demande au faux modèle, ou un programme jamais relevé, ne prouve rien", () => {
  const rendu = { pid: 1, code: 0, sortie: REPONSE, erreurs: "", fini: true };
  assert.equal(jugerALaMain(rendu, VU).ok, true);
  assert.match(jugerALaMain(rendu, { recues: 0, releve: true }).detail, /rien reçu/);
  const { ok, detail } = jugerALaMain(rendu, { recues: 1, releve: false });
  assert.equal(ok, false);
  assert.match(detail, /pas été relevé/);
});
