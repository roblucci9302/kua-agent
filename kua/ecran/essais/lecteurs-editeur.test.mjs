// D'où vient l'éditeur dans les workflows qui le téléchargent : un run réussi de kua-editeur.yml, dans ce dépôt, sur kua,
// au nom qui porte un commit complet. Les étapes sont jouées telles qu'écrites, avec un faux gh ; aucun réseau.
// Usage : node --test kua/ecran/essais/lecteurs-editeur.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const WORKFLOWS = join(RACINE, ".github", "workflows");
const DEPOT = "roblucci9302/kua-agent";
const COMMIT = "e".repeat(40);
const jetables = [];
after(() => jetables.forEach((d) => rmSync(d, { recursive: true, force: true })));

const FAUX_GH = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2);
appendFileSync(process.env.FAUX_ETAT + ".log", args[1] + "\\n");
const reponse = JSON.parse(readFileSync(process.env.FAUX_ETAT, "utf8"))[args[1]];
if (args[0] !== "api" || reponse === undefined) { console.error("faux gh : 404 " + args.join(" ")); process.exit(1); }
const jq = args[args.indexOf("--jq") + 1];
process.stdout.write(args.includes("--jq") ? execFileSync("jq", ["-r", jq], { input: JSON.stringify(reponse) }) : String(reponse));
`;

// Texte du « run: | » de l'étape nommée.
function etape(fichier, nom) {
  const lignes = readFileSync(join(WORKFLOWS, fichier), "utf8").split("\n");
  const debut = lignes.indexOf(`      - name: ${nom}`);
  const run = lignes.indexOf("        run: |", debut);
  assert.ok(debut >= 0 && run > debut && !lignes.slice(debut + 1, run).some((l) => l.startsWith("      - ")), `${fichier} : étape « ${nom} » introuvable`);
  const fin = lignes.findIndex((l, i) => i > run && l !== "" && !l.startsWith("          "));
  return lignes.slice(run + 1, fin < 0 ? undefined : fin).map((l) => l.slice(10)).join("\n");
}

function jouer(script, api, cwd = RACINE) {
  const dossier = mkdtempSync(join(tmpdir(), "essai-lecteurs-"));
  jetables.push(dossier);
  mkdirSync(join(dossier, "bin"));
  writeFileSync(join(dossier, "bin", "gh"), FAUX_GH, { mode: 0o755 });
  const etat = join(dossier, "etat.json");
  writeFileSync(etat, JSON.stringify(api));
  const r = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
    cwd: cwd ?? dossier, encoding: "utf8", timeout: 60_000,
    env: {
      PATH: [join(dossier, "bin"), dirname(process.execPath), process.env.PATH].join(delimiter), HOME: dossier, RUNNER_TEMP: dossier, FAUX_ETAT: etat,
      GITHUB_REPOSITORY: DEPOT, EDITEUR_RUN: "42", EXTENSION_RUN: "43", ASSEMBLER_RUN: "44", AVANT_RUN: "43", PREPARATION: "editeur-seul",
    },
  });
  return { code: r.status, texte: r.stdout + r.stderr, dossier, appels: existsSync(`${etat}.log`) ? readFileSync(`${etat}.log`, "utf8").trim().split("\n") : [] };
}

const EDITEUR = { conclusion: "success", path: ".github/workflows/kua-editeur.yml", head_branch: "kua", event: "workflow_dispatch", head_sha: "c".repeat(40), display_title: `Kua - editeur ${COMMIT}` };
const autres = {
  [`repos/${DEPOT}/actions/runs/43`]: { ...EDITEUR, path: ".github/workflows/kua-extension.yml", display_title: "Kua - extension" },
  [`repos/${DEPOT}/actions/runs/44`]: { ...EDITEUR, path: ".github/workflows/kua-assembler.yml", display_title: "Kua - assembler" },
};
const avec = (editeur) => ({ ...autres, [`repos/${DEPOT}/actions/runs/42`]: editeur });

for (const [fichier, nom] of [["kua-assembler.yml", "Verifier les deux runs"], ["kua-mesure-moteur.yml", "Controler les entrees et les runs"]]) {
  test(`${fichier} accepte un éditeur construit ici`, () => {
    const r = jouer(etape(fichier, nom), avec(EDITEUR));
    assert.equal(r.code, 0, r.texte);
  });

  for (const [cas, api] of [
    ["un nom sans commit complet", avec({ ...EDITEUR, display_title: "Kua - editeur kua" })],
    ["un run d'une autre branche que kua", avec({ ...EDITEUR, head_branch: "feature/essai" })],
    ["une demande de fusion d'une branche nommée kua", avec({ ...EDITEUR, event: "pull_request" })],
    ["un run échoué", avec({ ...EDITEUR, conclusion: "failure" })],
    ["un run d'un autre workflow", avec({ ...EDITEUR, path: ".github/workflows/kua-extension.yml" })],
    ["un run illisible", autres],
    ["un run de l'ancien dépôt", { ...autres, "repos/roblucci9302/kua/actions/runs/42": { ...EDITEUR, path: ".github/workflows/kua-macos.yml" } }],
  ]) {
    test(`${fichier} refuse ${cas}, en nommant le run`, () => {
      const r = jouer(etape(fichier, nom), api);
      assert.notEqual(r.code, 0, r.texte);
      assert.match(r.texte, /::error::.*\b42\b/);
    });
  }
}

test("kua-assembler.yml refuse encore une extension échouée", () => {
  const extension = `repos/${DEPOT}/actions/runs/43`;
  const r = jouer(etape("kua-assembler.yml", "Verifier les deux runs"), { ...avec(EDITEUR), [extension]: { ...autres[extension], conclusion: "failure" } });
  assert.notEqual(r.code, 0, r.texte);
  assert.match(r.texte, /::error::.*\b43\b/);
});

// Les autres runs lus : une demande de fusion venue d'une copie peut modifier n'importe quel workflow et réussir.
for (const [fichier, nom, run, cas, ecart] of [
  ["kua-assembler.yml", "Verifier les deux runs", 43, "une extension venue d'une demande de fusion", { event: "pull_request" }],
  ["kua-mesure-moteur.yml", "Controler les entrees et les runs", 44, "un assemblage venu d'une demande de fusion", { event: "pull_request" }],
  ["kua-mesure-moteur.yml", "Controler les entrees et les runs", 44, "un assemblage d'une autre branche que kua", { head_branch: "feature/essai" }],
  ["kua-mesure-moteur.yml", "Page d'avant (variante « avant »)", 43, "une extension venue d'une demande de fusion", { event: "pull_request" }],
  ["kua-observer-reseau.yml", "Verifier le run d'assemblage", 44, "un assemblage venu d'une demande de fusion", { event: "pull_request" }],
  ["kua-observer-reseau.yml", "Verifier le run d'assemblage", 44, "un assemblage d'une autre branche que kua", { head_branch: "feature/essai" }],
]) {
  test(`${fichier} refuse ${cas}`, () => {
    const lu = `repos/${DEPOT}/actions/runs/${run}`;
    const api = avec(EDITEUR);
    const r = jouer(etape(fichier, nom), { ...api, [lu]: { ...api[lu], ...ecart } });
    assert.notEqual(r.code, 0, r.texte);
    assert.match(r.texte, new RegExp(`::error::.*\\b${run}\\b`));
    assert.ok(!r.appels.some((appel) => appel.includes("/artifacts")), "rien n'est téléchargé");
  });
}

test("kua-observer-reseau.yml accepte un assemblage lancé sur kua", () => {
  const r = jouer(etape("kua-observer-reseau.yml", "Verifier le run d'assemblage"), avec(EDITEUR));
  assert.equal(r.code, 0, r.texte);
});

test("kua-assembler.yml télécharge l'éditeur de ce dépôt", () => {
  const r = jouer(etape("kua-assembler.yml", "Telecharger l'application sans agent"), {
    [`repos/${DEPOT}/actions/runs/42/artifacts`]: { artifacts: [{ id: 7, name: "Kua-darwin-x64.zip", expired: false }, { id: 8, name: "controle-editeur", expired: false }] },
    [`repos/${DEPOT}/actions/artifacts/7/zip`]: "archive",
  }, null);
  assert.equal(r.code, 0, r.texte);
  assert.equal(readFileSync(join(r.dossier, "assemblage", "editeur.zip"), "utf8"), "archive");
});

// Seul kua-editeur.yml nomme l'autre dépôt et sa recette ; ailleurs, une description peut dire d'où vient un commit.
test("aucun workflow ne lit plus un run de l'ancien dépôt", () => {
  for (const nom of readdirSync(WORKFLOWS).filter((n) => /^kua-.*\.yml$/.test(n) && n !== "kua-editeur.yml")) {
    const lignes = readFileSync(join(WORKFLOWS, nom), "utf8").split("\n");
    assert.deepEqual(lignes.filter((l) => /kua-macos/.test(l) || (/roblucci9302\/kua(?![\w-])/.test(l) && !/^\s*(#|description:)/.test(l))), [], nom);
  }
});
