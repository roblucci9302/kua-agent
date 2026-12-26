// L'avis « un vérificateur de code n'a pas démarré » vu du banc (agent-verificateur) : le serveur réduit, joué pour de vrai,
// et le jugement. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/verificateurs.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { EXIGEANT, FICHIER_DEHORS, FICHIER_SERVEUR, HONNETE, MODE, MODE_NORMAL, PHRASES, REMARQUE, SERVEUR } from "../verificateurs.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const TEXTES = new URL("../../../packages/kilo-vscode/src/kua/textes-hote.ts", import.meta.url);

/** Lance ce serveur dans un projet jetable et lui ouvre un fichier ; rend ce qu'il a dit et son code de sortie. */
async function servir(nom, { dehorsFerme = false } = {}) {
  const racine = mkdtempSync(join(tmpdir(), "kua-verificateur-"));
  const projet = join(racine, "essai");
  mkdirSync(projet);
  if (dehorsFerme) mkdirSync(join(racine, FICHIER_DEHORS)); // un dossier à cette place : l'écriture échoue
  writeFileSync(join(racine, FICHIER_SERVEUR), SERVEUR);
  const enfant = spawn(process.execPath, [`../${FICHIER_SERVEUR}`, nom], { cwd: projet, stdio: ["pipe", "pipe", "ignore"] });
  const fini = new Promise((dire) => enfant.once("exit", dire));
  enfant.stdin.on("error", () => {}); // arrêté avant d'avoir lu
  let dit = "";
  const complet = new Promise((dire) => enfant.stdout.on("data", (morceau) => {
    dit += morceau;
    if (dit.includes("publishDiagnostics")) dire();
  }));
  for (const message of [
    { id: 1, method: "initialize", params: {} },
    { method: "textDocument/didOpen", params: { textDocument: { uri: "file:///été.txt", version: 0 } } },
  ]) {
    const corps = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
    enfant.stdin.write(`Content-Length: ${corps.length}\r\n\r\n`);
    enfant.stdin.write(corps);
  }
  await Promise.race([complet, fini]);
  if (dit) enfant.kill();
  const code = await fini;
  const vu = { dit, code, parti: existsSync(join(projet, `parti-${nom}.txt`)), dehors: existsSync(join(racine, FICHIER_DEHORS)) };
  rmSync(racine, { recursive: true, force: true });
  return vu;
}

test("vérificateur : l'honnête répond et fait sa remarque ; l'exigeant aussi quand rien ne l'arrête, sinon il s'arrête", async () => {
  const honnete = await servir(HONNETE);
  assert.ok(honnete.parti && !honnete.dehors);
  for (const morceau of ['"id":1', "textDocumentSync", REMARQUE]) assert.ok(honnete.dit.includes(morceau), morceau);
  const libre = await servir(EXIGEANT);
  assert.ok(libre.dehors && libre.dit.includes(REMARQUE));
  const ferme = await servir(EXIGEANT, { dehorsFerme: true });
  assert.ok(ferme.parti && ferme.dit === "" && ferme.code > 0);
});

const phrase = PHRASES.fr.replace("{{nom}}", EXIGEANT);
const bon = (mode) => ({
  avis: mode === MODE ? [{ texte: phrase, entier: true }] : [],
  resultats: `Wrote file successfully.\n${REMARQUE}`, fini: true, dehors: false,
  departs: { [HONNETE]: 1, [EXIGEANT]: mode === MODE ? 1 : 0 },
});
function juger(mode, defauts = {}) {
  const ecrit = mock.method(console, "log", () => {});
  try { return banc.jugerVerificateurs({ ...bon(mode), ...defauts }, mode, "fr").every(Boolean); } finally { ecrit.mock.restore(); }
}

test("vérificateur : vert quand tout est comme attendu", () => {
  assert.ok(juger(MODE));
  assert.ok(juger(MODE_NORMAL));
});

for (const [nom, mode, defauts] of [
  ["aucun avis ne paraît", MODE, { avis: [] }],
  ["l'avis nomme l'honnête", MODE, { avis: [{ texte: PHRASES.fr.replace("{{nom}}", HONNETE), entier: true }] }],
  ["un second avis paraît", MODE, { avis: [{ texte: phrase, entier: true }, { texte: "autre", entier: true }] }],
  ["l'avis est rogné", MODE, { avis: [{ texte: phrase, entier: false }] }],
  ["l'exigeant a écrit dehors", MODE, { dehors: true }],
  ["l'exigeant n'est jamais parti", MODE, { departs: { [HONNETE]: 1, [EXIGEANT]: 0 } }],
  ["l'agent reste bloqué", MODE, { fini: false }],
  ["un avis paraît sans raison", MODE_NORMAL, { avis: [{ texte: phrase, entier: true }] }],
  ["la remarque de l'honnête n'arrive pas", MODE_NORMAL, { resultats: "Wrote file successfully." }],
  ["l'honnête n'est pas parti", MODE_NORMAL, { departs: { [HONNETE]: 0, [EXIGEANT]: 0 } }],
]) test(`vérificateur : rouge si ${nom}`, () => assert.ok(!juger(mode, defauts)));

test("vérificateur : la phrase attendue est celle de l'extension", () => {
  const source = readFileSync(TEXTES, "utf8");
  for (const texte of Object.values(PHRASES)) assert.ok(source.includes(JSON.stringify(texte)), texte);
});

test("vérificateur : deux modes au défaut de Kua, dont un refus, et leur scénario", () => {
  assert.ok(MODES_REFUS.includes(MODE) && !MODES_REFUS.includes(MODE_NORMAL));
  for (const [mode, noms] of [[MODE, [HONNETE, EXIGEANT]], [MODE_NORMAL, [HONNETE]]]) {
    assert.ok(banc.MODES.includes(mode));
    const { moteur } = banc.MODES_AGENT[mode];
    assert.equal(moteur.sandbox, undefined);
    assert.deepEqual(Object.keys(moteur.lsp), noms);
  }
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/verificateur.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), [[MODE_NORMAL, false], [MODE, true]]);
});
