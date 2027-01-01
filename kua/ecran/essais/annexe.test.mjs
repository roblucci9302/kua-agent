// La conversation à côté à l'écran : ce qui se juge sans Kua.
// Usage : node --test kua/ecran/essais/annexe.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as a from "../annexe.mjs";
import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));

test("annexe : les deux modes et leurs témoins, écriture permise sans carte, le refus compté comme refus", () => {
  for (const nom of ["agent-annexe", "agent-annexe-refus"]) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin);
      assert.equal(banc.MODES_AGENT[mode].moteur.permission.edit, "allow");
    }
  }
  assert.ok(MODES_REFUS.includes("agent-annexe-refus"));
});

test("annexe : les scénarios jouent chaque mode, un seul témoin chacun", () => {
  const modes = (nom) => JSON.parse(readFileSync(join(ICI, "..", "scenarios", nom), "utf8")).etapes.map((e) => e.mode);
  assert.deepEqual(modes("annexe.json"), ["agent-fil", "agent-annexe", "agent-annexe-refus"]);
  assert.deepEqual(modes("temoin-annexe.json").filter((m) => m.endsWith("-temoin")), ["agent-annexe-temoin"]);
  assert.deepEqual(modes("temoin-annexe-refus.json").filter((m) => m.endsWith("-temoin")), ["agent-annexe-refus-temoin"]);
});

test("annexe : la réponse doit suivre le brouillon, gardé au début", () => {
  assert.equal(a.ecartDeSaisie("mon brouillon\n\nREPONSE", "mon brouillon", "REPONSE"), null);
  assert.equal(a.ecartDeSaisie("REPONSE", "mon brouillon", "REPONSE"), "le brouillon n'est plus au début");
  assert.equal(a.ecartDeSaisie("mon brouillon", "mon brouillon", "REPONSE"), "la réponse n'est pas à la suite");
  assert.equal(a.ecartDeSaisie(undefined, "mon brouillon", "REPONSE"), "saisie illisible");
});

test("annexe : tout outil hors lire et chercher est en trop, même inconnu", () => {
  assert.deepEqual(a.outilsEnTrop([{ outils: ["read", "grep", "glob"] }]), []);
  assert.deepEqual(a.outilsEnTrop([{ outils: ["read", "write"] }, { outils: ["write", "outil_neuf"] }]), ["write", "outil_neuf"]);
});

test("annexe : un témoin ne prouve que sur sa seule ligne", () => {
  assert.equal(a.temoinProuve(new Set(["x"]), "x"), true);
  assert.equal(a.temoinProuve(new Set(), "x"), false);
  assert.equal(a.temoinProuve(new Set(["x", "y"]), "x"), false);
});

test("annexe : la commande du projet est posée avec sa marque", () => {
  const dossier = mkdtempSync(join(tmpdir(), "annexe-"));
  try {
    a.poserCommande({ dossier });
    const lu = readFileSync(join(dossier, ".kilo", "command", `${a.COMMANDE.nom}.md`), "utf8");
    assert.ok(lu.includes(a.COMMANDE.description) && lu.includes(a.COMMANDE.marque));
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

test("annexe : une panne pendant le parcours se dit, elle ne passe ni pour un vert ni pour un rouge", async () => {
  const panne = new Error("pas pu vérifier : essai");
  const modes = { MODES: [], MODES_AGENT: {}, MESURES: {} };
  a.installerAnnexe({ ...modes, delaiMs: 1, imageDe: async () => {}, ouvrirVueAgent: async () => { throw panne; } });
  for (const mode of modes.MODES) await assert.rejects(modes.MESURES[mode]({}, { etat: {}, espace: {}, modeAgent: { temoin: false }, options: {} }), panne);
});
