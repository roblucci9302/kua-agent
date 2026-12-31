// Gestes quotidiens, huitième série : ce qui se juge sans Kua. Les modes et leurs témoins, les projets posés, les textes
// partagés avec le faux modèle, les scénarios. Usage : node --test kua/ecran/essais/quotidien-8.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q8 from "../quotidien-8.mjs";

const NOMS = ["agent-corriger-relecture", "agent-plan-question"];
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(...chemin), "utf8");
const faux = lire(ICI, "..", "..", "observer", "faux_modele.py");
const dit = (mot) => assert.ok(faux.includes(JSON.stringify(mot).slice(1, -1)), mot);
const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);

function avecEspace(corps) {
  const racine = mkdtempSync(join(tmpdir(), "kua-q8-"));
  const dossier = join(racine, "projet");
  mkdirSync(dossier);
  try { corps({ dossier }); } finally { rmSync(racine, { recursive: true, force: true }); }
}
const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, ...args], { encoding: "utf8" }).trim();

test("quotidien 8 : les modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(q8.LIGNES_TEMOIN), NOMS);
  const source = lire(ICI, "..", "quotidien-8.mjs");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

test("quotidien 8 : le changement à relire porte son défaut, non validé", () => avecEspace((espace) => {
  q8.poserRelecture(espace);
  assert.equal(lire(espace.dossier, q8.REMISE.nom), q8.REMISE.defaut);
  assert.equal(git(espace.dossier, "status", "--porcelain"), `M ${q8.REMISE.nom}`);
  assert.notEqual(q8.REMISE.defaut, q8.REMISE.corrige);
}));

test("quotidien 8 : la ligne du plan qui dit le taux retenu", () => {
  assert.equal(q8.ligneRetenue(`# Plan\n\n${q8.RETENU}${q8.CHOIX_TAUX[0]}.\n`), `${q8.RETENU}${q8.CHOIX_TAUX[0]}.`);
  assert.equal(q8.ligneRetenue("# Plan\n"), "aucune");
  assert.equal(q8.ligneRetenue(""), "aucune");
});

test("quotidien 8 : la réponse reçue par le faux modèle se lit dans le résultat de la question", () => {
  assert.equal(q8.reponseRecue('User has answered your questions: "Que faire ?"="Tout corriger". You can'), "Tout corriger");
  assert.equal(q8.reponseRecue("aucune question ici"), "aucune");
});

test("quotidien 8 : un témoin qui n'atteint pas son geste dit « pas pu vérifier », jamais rouge ni vert", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, ENVOYEE: "envoyée", DOC_AGENT: "d", SELECTEUR_FIL: "fil",
    SELECTEUR_COMPOSEUR: "saisie", EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q8.installerQuotidien8(sans);
  for (const nom of NOMS) await assert.rejects(sans.MESURES[`${nom}-temoin`](null, { etat: {} }), sans.EchecDemarrage, nom);
});

test("quotidien 8 : le faux modèle et le banc disent les mêmes mots", () => {
  for (const mot of [q8.REMISE.defaut, q8.REMISE.corrige, q8.CHOIX_RELECTURE.corriger, q8.CHOIX_RELECTURE.rien, "CORRIGER-FIN-BANC", ...q8.CHOIX_TAUX, "PLAN-CHOIX-FIN-BANC", q8.RETENU]) dit(mot);
});

test("quotidien 8 : les scénarios jouent les modes, et un témoin chacun", () => {
  assert.deepEqual(modes("quotidien-8"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-8-plan-question"), [`${NOMS[1]}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-8-corriger-relecture"), [`${NOMS[0]}-temoin`, "agent-refus"]);
});
