// Gestes quotidiens, quatrième série : ce qui se juge sans Kua. Les modes et leurs témoins, les projets posés, le serveur MCP,
// les textes partagés avec le faux modèle, les scénarios. Usage : node --test kua/ecran/essais/quotidien-4.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q4 from "../quotidien-4.mjs";

const NOMS = ["agent-envoi-immediat", "agent-regles-personnelles", "agent-recherche-code", "agent-mcp", "agent-mode-debug"];
// Le sixième mode a ses scénarios à part (quotidien-5).
const MAINTENANT = "agent-envoyer-maintenant";
const TOUS = [NOMS[0], MAINTENANT, ...NOMS.slice(1)];
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(...chemin), "utf8");

function avecEspace(essai) {
  const espace = banc.preparerEspace(null, null);
  try {
    essai(espace);
  } finally {
    rmSync(espace.racine, { recursive: true, force: true });
  }
}

test("quotidien 4 : six modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(q4.LIGNES_TEMOIN), TOUS);
  const source = lire(ICI, "..", "quotidien-4.mjs");
  for (const nom of TOUS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

for (const temoin of [false, true]) {
  const cas = temoin ? " (témoin)" : "";
  test(`quotidien 4 : mes règles hors du projet${cas}`, () => avecEspace((espace) => {
    q4.poserReglesPersonnelles(espace, temoin);
    const perso = join(espace.racine, "xdg", "config", temoin ? "kilo" : "kua", "AGENTS.md");
    assert.ok(lire(perso).includes(q4.REGLE_PERSO));
    assert.ok(lire(espace.dossier, "AGENTS.md").includes(q4.REGLE_PROJET));
  }));

  test(`quotidien 4 : le mot cherché, et le dossier ignoré${cas}`, () => avecEspace((espace) => {
    q4.poserRecherche(espace, temoin);
    assert.equal(lire(espace.dossier, q4.TROUVE.fichier).split("\n")[q4.TROUVE.ligne - 1], q4.TROUVE.texte);
    const suivis = execFileSync("git", ["-C", espace.dossier, "ls-files"], { encoding: "utf8" });
    assert.equal(suivis.includes(q4.IGNORE.fichier), temoin);
  }));

  test(`quotidien 4 : le serveur MCP répond à initialize, tools/list et tools/call${cas}`, () => avecEspace((espace) => {
    q4.poserMcp(espace, temoin);
    const [commande, script] = JSON.parse(lire(espace.dossier, "kilo.json")).mcp.banc.command;
    const demandes = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "code_secret", arguments: { mot: q4.MCP.mot } } },
      { jsonrpc: "2.0", id: 4, method: "resources/list" },
    ];
    const sortie = execFileSync(commande, [script], { input: demandes.map((d) => `${JSON.stringify(d)}\n`).join(""), encoding: "utf8" });
    const [debut, outils, appel, inconnu] = sortie.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(debut.result.protocolVersion, "2025-06-18");
    assert.equal(`banc_${outils.result.tools[0].name}`, q4.OUTIL_MCP);
    assert.equal(appel.result.content[0].text, temoin ? q4.MCP.autre : q4.MCP.reponse);
    assert.equal(inconnu.error.code, -32601);
    assert.ok(lire(espace.dossier, q4.MCP.appels).includes(q4.MCP.mot));
  }));
}

test("quotidien 4 : la commande de vérification écrit son témoin et rend son code", () => avecEspace((espace) => {
  q4.poserDebug(espace);
  assert.equal(existsSync(join(espace.dossier, q4.VERIF.temoin)), false);
  const [commande, script] = q4.COMMANDE_DEBUG.split(" ");
  assert.ok(execFileSync(commande, [script], { cwd: espace.dossier, encoding: "utf8" }).includes(q4.VERIF.code));
  assert.ok(existsSync(join(espace.dossier, q4.VERIF.temoin)));
}));

test("quotidien 4 : le faux modèle et le banc disent les mêmes mots", () => {
  const faux = lire(ICI, "..", "..", "observer", "faux_modele.py");
  for (const mot of [q4.MOT_CHERCHE, q4.OUTIL_MCP, q4.COMMANDE_DEBUG]) assert.ok(faux.includes(`"${mot}"`), mot);
});

test("quotidien 4 : les scénarios jouent les cinq modes, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-4"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("quotidien-4-suite"), [NOMS[2], NOMS[3], "agent-refus"]);
  assert.deepEqual(modes("quotidien-4-debug"), [NOMS[4], "agent-refus"]);
  for (const nom of NOMS) assert.deepEqual(modes(`temoin-quotidien-4-${nom.slice("agent-".length)}`), [`${nom}-temoin`, "agent-refus"]);
});

test("quotidien 5 : « Envoyer maintenant » a son scénario et son témoin", () => {
  const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-5"), [MAINTENANT, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-5-envoyer"), [`${MAINTENANT}-temoin`, "agent-refus"]);
});

// Le mode « Debug » joué contre une fausse vue : ce que le faux modèle a reçu et ce que l'écran montre sont donnés.
async function jouerDebug({ carte = false, raison = true }) {
  const faux = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, ENVOYEE: "envoyée", DOC_AGENT: "d", SELECTEUR_FIL: "fil", SELECTEUR_CARTE: "carte",
    ligne: (nom, attendu, obtenu, ok) => ({ nom, ok }),
    ouvrirVueAgent: async () => ({ pret: true, resultat: { nom: "vue", ok: true } }),
    envoyerQuestion: async () => "envoyée",
    pointer: async () => true, auRepos: async () => true, imageDe: async () => {}, releverTextes: async () => {},
    attendreValeur: async (lireValeur) => lireValeur(),
    attendreCondition: async (_client, expr) => raison || !expr.includes("protection"),
    lireJournalFaux: () => [{ outils: ["bash"], resultats_outils: 1, corps: { messages: [
      { role: "system", content: q4.CONSIGNE_DEBUG },
      { role: "user", content: "DEBUG-DEMANDE" },
      { role: "tool", content: q4.VERIF.code },
    ] } }],
  };
  q4.installerQuotidien4(faux);
  const espace = banc.preparerEspace(null, null);
  try {
    q4.poserDebug(espace);
    writeFileSync(join(espace.dossier, q4.VERIF.temoin), "lancee");
    const client = { evaluer: async (expr) => (expr.startsWith("!!d?.querySelector(\"carte") ? carte : "Debug") };
    const lignes = await faux.MESURES["agent-mode-debug"](null, { etat: { clientAgent: client }, espace, modeAgent: {}, options: {} });
    return lignes.filter((l) => !l.ok).map((l) => l.nom);
  } finally {
    rmSync(espace.racine, { recursive: true, force: true });
  }
}

test("quotidien 4 : Debug attend une commande partie sans carte, et la raison dite dans le fil", async () => {
  assert.deepEqual(await jouerDebug({}), []);
  assert.deepEqual(await jouerDebug({ carte: true }), ["la commande part sans me demander"]);
  assert.deepEqual(await jouerDebug({ raison: false }), ["le fil dit pourquoi elle est partie sans demander"]);
});
