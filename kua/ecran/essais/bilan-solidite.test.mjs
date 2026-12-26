// Essais de kua/ecran/bilan-solidite.sh : un faux gh, placé dans le PATH, sert des réponses de GitHub par le filtre jq
// demandé. Aucun réseau. Usage : node --test kua/ecran/essais/bilan-solidite.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const COMMANDE = join(dirname(fileURLToPath(import.meta.url)), "..", "bilan-solidite.sh");
const racines = [];
after(() => racines.forEach((r) => rmSync(r, { recursive: true, force: true })));

const FAUX_GH = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const etat = JSON.parse(readFileSync(join(__dirname, "etat.json"), "utf8"));
const url = new URL("https://x/" + args[1]);
const rendre = (v) => { process.stdout.write(execFileSync("jq", ["-r", args[args.indexOf("--jq") + 1]], { input: JSON.stringify(v) })); process.exit(0); };
let m;
if (etat.panne && url.pathname.includes(etat.panne)) { console.error("faux gh : panne"); process.exit(1); }
if (url.pathname.endsWith("/workflows/kua-ecran.yml/runs")) {
  const branche = url.searchParams.get("branch");
  const runs = etat.runs.filter((r) => !branche || r.head_branch === branche);
  rendre({ workflow_runs: url.searchParams.get("page") === "1" ? runs : [] });
}
if ((m = /\\/runs\\/(\\d+)\\/artifacts$/.exec(url.pathname))) rendre({ artifacts: etat.artefacts[m[1]] ?? [] });
if ((m = /\\/runs\\/(\\d+)\\/jobs$/.exec(url.pathname))) rendre({ jobs: [{ steps: [{ name: "Set up job", conclusion: "success" }, ...(etat.etapes[m[1]] ? [{ name: etat.etapes[m[1]], conclusion: "failure" }] : [])] }] });
if ((m = /\\/artifacts\\/(\\d+)\\/zip$/.exec(url.pathname))) { process.stdout.write(readFileSync(join(__dirname, m[1] + ".zip"))); process.exit(0); }
console.error("faux gh : " + args.join(" "));
process.exit(1);
`;

// Un run : son rapport (compte rendu déposé), son étape de GitHub en échec, ou son artefact expiré.
function preparer(runs, { panne } = {}) {
  const racine = mkdtempSync(join(tmpdir(), "essai-bilan-"));
  racines.push(racine);
  writeFileSync(join(racine, "gh"), FAUX_GH, { mode: 0o755 });
  const etat = { panne, runs: [], artefacts: {}, etapes: {} };
  runs.forEach(({ conclusion = "failure", status = "completed", branche = "kua", rapport, etape, expire }, i) => {
    const id = i + 1;
    etat.runs.push({ id, status, conclusion, head_branch: branche });
    if (rapport) {
      writeFileSync(join(racine, "rapport.json"), JSON.stringify(rapport));
      execFileSync("zip", ["-q", "-j", join(racine, `${id + 100}.zip`), join(racine, "rapport.json")]);
    }
    if (rapport || expire) etat.artefacts[id] = [{ id: id + 100, name: "ecran-kua", expired: !!expire }];
    if (etape) etat.etapes[id] = etape;
  });
  writeFileSync(join(racine, "etat.json"), JSON.stringify(etat));
  return racine;
}

function jouer(racine, ...args) {
  const r = spawnSync("bash", [COMMANDE, ...args], { encoding: "utf8", env: { ...process.env, PATH: `${racine}${delimiter}${process.env.PATH}` } });
  return { code: r.status, texte: r.stdout + r.stderr };
}

const rouge = (cause) => ({ verdict: "ROUGE", etapes: [{ statut: "reussi" }, { statut: "echec", ...(cause ? { cause } : {}) }, { statut: "non-jouee" }] });
const RUNS = [
  { rapport: rouge("travail") },
  { rapport: { verdict: "INDÉTERMINÉ", cause: "machine", etapes: [{ statut: "non-jouee" }] } },
  { rapport: { verdict: "INDÉTERMINÉ", cause: "outil", etapes: [{ statut: "indeterminee", cause: "outil" }] } },
  { rapport: rouge(null) },
  { etape: "Controler les entrees" },
  { etape: "Telecharger l'application assemblee" },
  { expire: true },
  { etape: "Ouvrir Kua et verifier le scenario" },
  { conclusion: "success", rapport: { verdict: "VERT", etapes: [{ statut: "reussi" }] } },
  { conclusion: "cancelled" },
  { status: "in_progress", conclusion: null },
  { branche: "essai/banc", rapport: rouge("travail") },
  // La signature peut être cassée par ce qu'on a assemblé : rien ne prouve que l'outil ou la machine y sont pour quelque chose.
  { etape: "Decompresser et controler la signature" },
];

test("une ligne par cause, les anciens comptes rendus non classés, jamais devinés", () => {
  const r = jouer(preparer(RUNS), "20", "kua");
  assert.equal(r.code, 0, r.texte);
  assert.match(r.texte, /12 vérifications lues \(branche kua\) : 9 en échec, 1 vertes, 2 annulées ou en cours/);
  assert.match(r.texte, /^travail jugé : 1 \(1\)$/m);
  assert.match(r.texte, /^outil : 2 \(3 5\)$/m);
  assert.match(r.texte, /^machine : 2 \(2 6\)$/m);
  assert.match(r.texte, /^non classé : 4 \(4 7 8 13\)$/m);
  assert.match(r.texte, /^Sur 9 échecs : 4 prouvés hors du travail jugé \(outil ou machine\), 1 du travail jugé, 4 non classés$/m);
});

test("sans branche : toutes ; n borne le nombre de runs lus", () => {
  assert.match(jouer(preparer(RUNS), "20").texte, /13 vérifications lues \(toutes les branches\) : 10 en échec/);
  assert.match(jouer(preparer(RUNS), "2").texte, /2 vérifications lues .* : 2 en échec/);
});

test("GitHub muet : « pas pu être fait » (sortie 3), aucun chiffre", () => {
  for (const panne of ["workflows", "artifacts", "jobs", "zip"]) {
    const r = jouer(preparer(RUNS, { panne }), "20");
    assert.equal(r.code, 3, `${panne} : ${r.texte}`);
    assert.doesNotMatch(r.texte, /sur \d+/, panne);
  }
});

test("argument faux : sortie 2", () => {
  for (const args of [["zéro"], ["0"], ["5", "a b"]]) assert.equal(jouer(preparer(RUNS), ...args).code, 2, args.join(" "));
});
