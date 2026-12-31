// Gestes quotidiens, dixième série : ce qui se juge sans Kua. Les modes et leurs témoins, le décor de la reprise, les scénarios. Usage : node --test kua/ecran/essais/quotidien-10.test.mjs
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q10 from "../quotidien-10.mjs";
import { EXTENSION } from "../quotidien-9.mjs";
import { installerRepriseReglages } from "../reprise-reglages.mjs";

const NOMS = ["agent-reprise-raccourcis-extensions"];
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(...chemin), "utf8");
const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
const jetable = (t) => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-q10-"));
  t.after(() => rmSync(dossier, { recursive: true, force: true }));
  return dossier;
};

test("quotidien 10 : les modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(q10.LIGNES_TEMOIN), NOMS);
  const source = lire(ICI, "..", "quotidien-10.mjs");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

test("quotidien 10 : la reprise attend un raccourci et une extension, le témoin un raccourci seul", () => {
  assert.equal(`${q10.MANIFESTE.publisher}.${q10.MANIFESTE.name}`, EXTENSION);
  assert.deepEqual(JSON.parse(q10.SOURCES["keybindings.json"]), [q10.RACCOURCI]);
  assert.deepEqual(q10.attenduReprise(false).parties, ["Raccourcis : 1", "Extensions : 1"]);
  assert.match(q10.attenduReprise(false).message, /raccourcis : 1, extraits : 0, extensions : 1\. Laissés : 0\.$/);
  assert.deepEqual(q10.attenduReprise(true).parties, ["Raccourcis : 1"]);
  assert.match(q10.attenduReprise(true).message, /extensions : 0\. Laissés : 0\.$/);
});

test("quotidien 10 : la reprise ne réussit qu'avec le raccourci écrit et le dossier de l'extension", () => {
  const ecrit = `// Kua\n${q10.SOURCES["keybindings.json"]}`;
  const dossier = [`${EXTENSION}-2.25.1-universal`, "extensions.json"];
  assert.equal(q10.etatReprise(ecrit, dossier), q10.REPRISE_REUSSIE);
  assert.equal(q10.etatReprise(ecrit, []), "raccourci : écrit, extension : absente");
  assert.equal(q10.etatReprise(null, dossier), "raccourci : absent, extension : présente");
});

test("quotidien 10 : le décor pose l'extension et ne retire que ce qu'il a créé", (t) => {
  const rien = { MODES: [], MODES_AGENT: {}, MESURES: {}, panne: (m) => new Error(m), langueDuSysteme: () => ({ regler() {}, remettre() {} }) };
  const { poser } = installerRepriseReglages(rien);
  const decor = (maison) => poser({ env: { RUNNER_ENVIRONMENT: "github-hosted" }, plateforme: "darwin", maison,
    sources: q10.SOURCES, installees: { [q10.DOSSIER_EXTENSION]: q10.MANIFESTE } });
  for (const avant of [[], [".vscode"], [".vscode", "extensions"]]) {
    const maison = jetable(t);
    if (avant.length) mkdirSync(join(maison, ...avant), { recursive: true });
    const pose = decor(maison);
    const manifeste = JSON.parse(lire(maison, ".vscode", "extensions", q10.DOSSIER_EXTENSION, "package.json"));
    assert.deepEqual(manifeste, q10.MANIFESTE);
    assert.equal(lire(pose.utilisateur, "keybindings.json"), q10.SOURCES["keybindings.json"]);
    assert.deepEqual(readdirSync(pose.utilisateur).sort(), ["keybindings.json", "snippets"]);
    pose.retirer();
    assert.ok(!existsSync(pose.utilisateur), avant.join("/"));
    assert.ok(!existsSync(join(maison, ".vscode", "extensions", q10.DOSSIER_EXTENSION)));
    assert.equal(existsSync(join(maison, ".vscode")), avant.length > 0);
    assert.equal(existsSync(join(maison, ".vscode", "extensions")), avant.length > 1);
  }
});

test("quotidien 10 : un témoin qui n'atteint pas son geste dit « pas pu vérifier », jamais rouge ni vert", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
    reprise: { poser: () => ({}), preparer: () => () => {}, lancer: async () => null, attendreLecture: async () => 1 },
  };
  q10.installerQuotidien10(sans);
  for (const nom of NOMS) await assert.rejects(sans.MESURES[`${nom}-temoin`](null, { etat: { client: { evaluer: async () => false, envoyer: async () => {} } }, modeAgent: { temoin: true } }), sans.EchecDemarrage, nom);
});

test("quotidien 10 : les scénarios jouent les modes, et un témoin chacun", () => {
  assert.deepEqual(modes("quotidien-10"), [NOMS[0], "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-10-reprise"), [`${NOMS[0]}-temoin`, "agent-refus"]);
});
