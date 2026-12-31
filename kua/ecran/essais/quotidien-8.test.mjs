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

const NOMS = ["agent-corriger-relecture", "agent-plan-question", "agent-conflit"];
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

test("quotidien 8 : la consigne attendue est bien celle que Kua envoie", () => {
  const source = lire(ICI, "..", "..", "..", "packages", "kilo-vscode", "src", "agent-manager", "base-update.ts");
  assert.ok(source.includes(q8.CONFLIT.consigne));
});

test("quotidien 8 : un projet avec sa branche de départ, sur un dépôt distant qui reste sur le disque", () => avecEspace((espace) => {
  q8.poserConflit(espace);
  assert.equal(git(espace.dossier, "rev-parse", "--abbrev-ref", "main@{upstream}"), "origin/main");
  assert.ok(!git(espace.dossier, "remote", "get-url", "origin").includes("://"), "aucune connexion extérieure");
  q8.avancerLaBase(espace);
  assert.equal(lire(espace.dossier, q8.CONFLIT.nom), q8.CONFLIT.base);
  assert.equal(git(espace.dossier, "rev-parse", "origin/main"), git(espace.dossier, "rev-parse", "main"));
  assert.equal(git(espace.dossier, "status", "--porcelain"), "");
}));

test("quotidien 8 : le conflit n'est résolu qu'avec les deux changements, sans marqueur ni fichier en conflit", () => {
  assert.equal(q8.etatDuConflit(q8.CONFLIT.resolu, ""), q8.CONFLIT_RESOLU);
  const marques = `<<<<<<< HEAD\n${q8.CONFLIT.copie}=======\n${q8.CONFLIT.base}>>>>>>> abc\n`;
  assert.equal(q8.etatDuConflit(marques, `UU ${q8.CONFLIT.nom}`), "copie : oui, base : oui, marqueurs : oui, en conflit pour git : oui");
  assert.equal(q8.etatDuConflit(q8.CONFLIT.copie, ""), "copie : oui, base : non, marqueurs : non, en conflit pour git : non");
  assert.equal(q8.etatDuConflit(q8.CONFLIT.base, ""), "copie : non, base : oui, marqueurs : non, en conflit pour git : non");
  assert.notEqual(q8.etatDuConflit(q8.CONFLIT.resolu, `AA ${q8.CONFLIT.nom}`), q8.CONFLIT_RESOLU);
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

test("quotidien 8 : j'accorde chaque carte de git jusqu'au fait attendu, et jamais une carte sans fin", async () => {
  // Les cartes à venir, une par commande ; le fait arrive quand il n'en reste plus.
  const decor = (cartes, arriveApres = 0) => {
    const clics = [];
    return { clics, outils: {
      attendreValeur: async (lire) => { for (let i = 0; i < 5; i++) { const v = await lire(); if (v) return v; } return null; },
      carte: async () => cartes[0] ?? null,
      accorder: async (lue) => { clics.push(lue); cartes.shift(); },
      arrive: () => !cartes.length && clics.length >= arriveApres,
    } };
  };
  const deux = decor(["commit", "fetch"], 2);
  assert.equal(await q8.accorderJusque(deux.outils), true);
  assert.deepEqual(deux.clics, ["commit", "fetch"]);
  const aucune = decor([]);
  assert.equal(await q8.accorderJusque(aucune.outils), true);
  assert.deepEqual(aucune.clics, []);
  assert.equal(await q8.accorderJusque(decor([], 1).outils), false);
  const sansFin = decor(Array(50).fill("encore"), 50);
  assert.equal(await q8.accorderJusque(sansFin.outils), false);
  assert.ok(sansFin.clics.length < 10);
});

test("quotidien 8 : le faux modèle et le banc disent les mêmes mots", () => {
  for (const mot of [q8.REMISE.defaut, q8.REMISE.corrige, q8.CHOIX_RELECTURE.corriger, q8.CHOIX_RELECTURE.rien, "CORRIGER-FIN-BANC", ...q8.CHOIX_TAUX, "PLAN-CHOIX-FIN-BANC", q8.RETENU, q8.CONFLIT.copie, q8.CONFLIT.resolu, q8.CONFLIT.consigne, "CONFLIT-COPIE-BANC", "CONFLIT-FIN-BANC"]) dit(mot);
});

test("quotidien 8 : les scénarios jouent les modes, et un témoin chacun", () => {
  assert.deepEqual(modes("quotidien-8"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("quotidien-8-gestionnaire"), [NOMS[2], "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-8-conflit"), [`${NOMS[2]}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-8-plan-question"), [`${NOMS[1]}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-8-corriger-relecture"), [`${NOMS[0]}-temoin`, "agent-refus"]);
});
