// L'agent exécute une cellule d'un carnet : ce qui se juge sans Kua, noyau d'essai compris.
// Usage : node --test kua/ecran/essais/quotidien-18.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import * as banc from "../mesurer-coque.mjs";
import * as q17 from "../quotidien-17.mjs";
import * as q18 from "../quotidien-18.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(ICI, ...chemin), "utf8");
const EXECUTER = "agent-carnet-executer";
const BASES = [EXECUTER, `${EXECUTER}-refus`, "agent-carnet-sans-noyau"];

/** Le projet que prépare un mode, dans un espace jetable. */
async function preparer(mode, jouer) {
  const racine = mkdtempSync(join(tmpdir(), "q18-"));
  try {
    const espace = { racine, dossier: join(racine, "essai"), extensions: join(racine, "extensions") };
    for (const chemin of [espace.dossier, espace.extensions]) mkdirSync(chemin);
    banc.MODES_AGENT[mode].preparer(espace);
    return await jouer(espace);
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
}
const noyauDe = (espace) => join(espace.extensions, "kua-banc.noyau-1.0.0");

test("exécuter : les modes, leurs témoins, et le réglage le plus large", () => {
  for (const base of BASES) {
    for (const [mode, temoin] of [[base, false], [`${base}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
      assert.equal(banc.MODES_AGENT[mode].moteur.permission.notebook_execute, "allow");
    }
    assert.equal(q18.LIGNES_TEMOIN[base].length, 1);
  }
});

test("exécuter : le noyau est posé partout, sauf sans noyau, où seul le témoin l'a", async () => {
  const pose = (mode) => preparer(mode, (espace) => { try { return !!readFileSync(join(noyauDe(espace), "noyau.js")); } catch { return false; } });
  assert.deepEqual(await Promise.all(BASES.map(pose)), [true, true, false]);
  assert.deepEqual(await Promise.all(BASES.map((b) => pose(`${b}-temoin`))), [true, true, true]);
});

test("exécuter : l'autre carnet a une autre cellule au même rang", async () => {
  await preparer(EXECUTER, (espace) => {
    const cellule = (nom) => JSON.parse(readFileSync(join(espace.dossier, nom), "utf8")).cells[1].source.join("");
    assert.equal(cellule(q17.NOM), q18.CELLULE);
    assert.match(cellule("autre.ipynb"), /^piege = 1/);
  });
});

test("exécuter : le noyau d'essai note la cellule et son carnet, puis rend une sortie", async () => {
  await preparer(EXECUTER, async (espace) => {
    const journal = join(espace.racine, "journal.jsonl");
    const noyau = { updateNotebookAffinity() {}, createNotebookCellExecution: () => ({ start() {}, replaceOutput: async (s) => { sorties.push(...s); }, appendOutput: async (s) => { sorties.push(...s); }, end() {} }) };
    const sorties = [];
    const vscode = { notebooks: { createNotebookController: () => noyau }, NotebookControllerAffinity: {}, workspace: { notebookDocuments: [], onDidOpenNotebookDocument() {} },
      NotebookCellOutput: class { constructor(items) { this.items = items; } }, NotebookCellOutputItem: { stdout: (t) => t } };
    const exports = {};
    const requis = createRequire(import.meta.url);
    vm.runInNewContext(q18.codeDuNoyau(journal), { exports, require: (nom) => (nom === "vscode" ? vscode : requis(nom)), Date, JSON, setTimeout: (suite) => suite() });
    exports.activate({ subscriptions: [] });
    await noyau.executeHandler([{ document: { getText: () => q18.CELLULE } }], { uri: { fsPath: `/x/${q17.NOM}` } });
    assert.equal(q18.etatDuNoyau([JSON.parse(readFileSync(journal, "utf8"))]), q18.BONNE_EXECUTION);
    const outputs = sorties.map(({ items: [text] }) => ({ output_type: "stream", name: "stdout", text }));
    // Une sortie par ligne, ou les deux réunies : le même carnet.
    for (const o of [outputs, [{ ...outputs[0], text: outputs.map((s) => s.text) }]]) assert.equal(q18.sortiesDe(JSON.stringify({ cells: [{ cell_type: "code", source: "", outputs: o }] })), q18.SORTIE);
    assert.notEqual(q18.sortiesDe(JSON.stringify({ cells: [{ cell_type: "code", source: "", outputs: outputs.slice(0, 1) }] })), q18.SORTIE);
  });
});

test("exécuter : le mauvais carnet, une autre cellule ou deux fois ne passent pas", () => {
  const bonne = { carnet: q17.NOM, texte: q18.CELLULE };
  for (const autres of [[], [{ ...bonne, carnet: "autre.ipynb" }], [{ ...bonne, texte: "piege = 1" }], [bonne, bonne]]) assert.notEqual(q18.etatDuNoyau(autres), q18.BONNE_EXECUTION);
});

test("exécuter : les textes sont ceux du faux modèle", () => {
  const faux = lire("..", "..", "observer", "faux_modele.py");
  for (const texte of [q18.FIN, '"carnet-executer"', '"notebook_execute"']) assert.ok(faux.includes(texte), texte);
});

test("exécuter : un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = { MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok, ouvrirVueAgent: async () => ({ pret: false, resultat: false }) };
  q18.installerQuotidien18(sans);
  for (const base of BASES) await assert.rejects(sans.MESURES[`${base}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("exécuter : les scénarios jouent les modes, et un seul témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("carnet-executer"), [EXECUTER, "agent-fil", ...BASES.slice(1)]);
  assert.deepEqual(modes("temoin-carnet-executer"), ["agent-refus", `${BASES[0]}-temoin`]);
  assert.deepEqual(modes("temoin-carnet-executer-refus"), ["agent-refus", `${BASES[1]}-temoin`]);
  assert.deepEqual(modes("temoin-carnet-sans-noyau"), ["agent-refus", `${BASES[2]}-temoin`]);
});
