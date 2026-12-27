// Essais de kua/ecran/verifier-sur-github.sh : un faux gh, placé dans le PATH, rejoue GitHub depuis un fichier
// d'état. Aucun réseau, aucun lancement réel, Kua jamais ouvert.
// Usage : node --test kua/ecran/essais/verifier-sur-github.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const ECRAN = join(dirname(fileURLToPath(import.meta.url)), "..");
const COMMANDE = join(ECRAN, "verifier-sur-github.sh");
const SCENARIO = join(ECRAN, "scenarios", "question-et-refus.json");
const BANC = join(ECRAN, "mesurer-coque.mjs");
const AGENT = "roblucci9302/kua-agent";
const EDITEUR = "roblucci9302/kua";
const TETE = "a".repeat(40);
const TETE_KUA = "c".repeat(40);
const TETE_EDITEUR = "e".repeat(40);
const BRANCHE = "feature/essai";
const EXT = `${AGENT}|kua-extension.yml`;
const EDI = `${AGENT}|kua-editeur.yml`;
const ASS = `${AGENT}|kua-assembler.yml`;
const ECR = `${AGENT}|kua-ecran.yml`;
const racines = [];
after(() => racines.forEach((r) => rmSync(r, { recursive: true, force: true })));

// État : runs par « dépôt|workflow », du plus récent au plus ancien. `sondages` : lectures avant la fin ; `fin` : conclusion.
const FAUX_GH = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const { appendFileSync, mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const FICHIER = process.env.FAUX_ETAT;
const etat = JSON.parse(readFileSync(FICHIER, "utf8"));
const garder = () => writeFileSync(FICHIER, JSON.stringify(etat));
appendFileSync(FICHIER + ".log", JSON.stringify(args) + "\\n");
const option = (nom) => { const i = args.indexOf(nom); return i < 0 ? null : args[i + 1]; };
const rendre = (valeur) => {
  const jq = option("--jq");
  process.stdout.write(jq ? execFileSync("jq", ["-r", jq], { input: JSON.stringify(valeur) }) : typeof valeur === "string" ? valeur : JSON.stringify(valeur));
  process.exit(0);
};
const refuser = (m) => { console.error("faux gh : " + m); process.exit(1); };
const tous = () => Object.values(etat.runs).flat();
if (args[0] === "workflow" && args[1] === "run") {
  const depot = option("-R"), wf = args[2], ref = option("--ref"), entrees = {};
  args.forEach((a, i) => {
    if (a !== "-f" && a !== "-F") return;
    const [, nom, valeur] = /^([^=]+)=([\\s\\S]*)$/.exec(args[i + 1]);
    entrees[nom] = a === "-F" && valeur.startsWith("@") ? readFileSync(valeur.slice(1), "utf8") : valeur;
  });
  const id = etat.prochain++;
  const prevu = etat.lancements[wf] ?? {};
  const run = { id, status: "queued", conclusion: null, sondages: 1, fin: "success", event: "workflow_dispatch", head_branch: ref,
    head_sha: etat.refs[depot + " " + ref], path: ".github/workflows/" + wf, display_title: wf, ...prevu.run };
  if (wf === "kua-extension.yml") etat.artefacts[id] = [{ id: id + 1000, name: "kua-agent-darwin-x64", expired: false }];
  if (wf === "kua-editeur.yml") run.display_title = prevu.run?.display_title ?? "Kua - editeur " + entrees.commit;
  if (wf === "kua-editeur.yml") etat.artefacts[id] = [{ id: id + 1000, name: "Kua-darwin-x64.zip", expired: false }, { id: id + 2000, name: "controle-editeur", expired: false }];
  if (wf === "kua-assembler.yml") {
    etat.artefacts[id] = [{ id: id + 1000, name: "Kua-darwin-x64-assemble.zip", expired: false }];
    etat.journaux[id] = '2026-01-01T00:00:00Z   "editeur_run": ' + entrees.editeur_run + ',\\n2026-01-01T00:00:00Z   "extension_run": ' + entrees.extension_run + '\\n';
  }
  if (wf === "kua-ecran.yml") {
    run.display_title = "Kua - ecran " + entrees.agent_commit + " " + entrees.jeton;
    if (prevu.rapport !== null) {
      etat.artefacts[id] = [{ id: id + 1000, name: "ecran-kua", expired: false }];
      etat.rapports[id + 1000] = { verdict: "VERT", lieu: { ou: "github", run: id, lancement: entrees.jeton }, versions: { agent: entrees.agent_commit, editeur: entrees.editeur_commit },
        indetermine: null, etapes: [{ mode: "agent-fil", statut: "reussi" }, { mode: "agent-refus", statut: "reussi", refus: true }], ...prevu.rapport };
    }
  }
  (etat.runs[depot + "|" + wf] ??= []).unshift(run);
  // Une autre session lance le même workflow juste après.
  if (prevu.intrus) etat.runs[depot + "|" + wf].unshift({ ...run, ...prevu.intrus });
  garder();
  process.exit(0);
}
if (args[0] !== "api") refuser("commande inattendue " + args.join(" "));
const url = new URL("https://x/" + args.slice(1).find((a, i, t) => !a.startsWith("-") && !["-H", "--jq", "-X"].includes(t[i - 1])));
const chemin = url.pathname.slice(1);
let m;
if ((m = /^repos\\/([^/]+\\/[^/]+)\\/git\\/ref\\/heads\\/(.+)$/.exec(chemin))) {
  const sha = etat.refs[m[1] + " " + m[2]];
  sha ? rendre({ object: { sha } }) : refuser("404");
}
if ((m = /^repos\\/[^/]+\\/[^/]+\\/contents\\/(.+)$/.exec(chemin))) {
  const texte = etat.contenus[m[1] + "@" + url.searchParams.get("ref")];
  texte === undefined ? refuser("404") : rendre(texte);
}
if ((m = /^repos\\/([^/]+\\/[^/]+)\\/actions\\/workflows\\/([^/]+)\\/runs$/.exec(chemin))) {
  const q = url.searchParams;
  if (etat.illisible === m[2]) refuser("502");
  rendre({ workflow_runs: (etat.runs[m[1] + "|" + m[2]] ?? []).filter((r) => (!q.get("head_sha") || r.head_sha === q.get("head_sha")) && (!q.get("branch") || r.head_branch === q.get("branch")) && (!q.get("event") || r.event === q.get("event"))) });
}
if ((m = /\\/actions\\/runs\\/(\\d+)\\/artifacts$/.exec(chemin))) rendre({ artifacts: etat.artefacts[m[1]] ?? [] });
if ((m = /\\/actions\\/runs\\/(\\d+)\\/jobs$/.exec(chemin))) rendre({ jobs: [{ id: Number("9" + m[1]) }] });
if ((m = /\\/actions\\/jobs\\/9(\\d+)\\/logs$/.exec(chemin))) etat.journaux[m[1]] === undefined ? refuser("404") : rendre(etat.journaux[m[1]]);
if ((m = /\\/actions\\/runs\\/(\\d+)$/.exec(chemin))) {
  const run = tous().find((r) => r.id === Number(m[1])) ?? refuser("404");
  if (run.status !== "completed" && run.sondages-- <= 0) Object.assign(run, { status: "completed", conclusion: run.fin });
  garder();
  rendre(run);
}
if ((m = /\\/actions\\/artifacts\\/(\\d+)\\/zip$/.exec(chemin))) {
  if (!etat.rapports[m[1]]) refuser("téléchargement inattendu " + chemin);
  const dossier = mkdtempSync(FICHIER + ".zip-");
  writeFileSync(join(dossier, "rapport.json"), JSON.stringify(etat.rapports[m[1]]));
  writeFileSync(join(dossier, "rapport.html"), "<p>rapport</p>");
  if (!etat.zipSansImage) writeFileSync(join(dossier, "etape-1.png"), "image-a-abimer");
  // Sans compression, pour pouvoir abîmer l'image : unzip sort alors le reste, puis signale l'erreur.
  execFileSync("zip", ["-q", "-0", "-r", "a.zip", "."], { cwd: dossier });
  const octets = readFileSync(join(dossier, "a.zip"));
  if (etat.zipAbime) octets.write("X", octets.indexOf("image-a-abimer"));
  process.stdout.write(octets);
  process.exit(0);
}
refuser("adresse inattendue " + chemin);
`;

const run = (id, head_sha, plus = {}) => ({ id, status: "completed", conclusion: "success", event: "workflow_dispatch", head_branch: BRANCHE, head_sha, display_title: "x", ...plus });
const enCours = (sondages = 1, fin = "success") => ({ status: "in_progress", conclusion: null, sondages, fin });
const artefact = (id, name, expired = false) => ({ id: id + 1000, name, expired });
const notes = (editeur, extension) => `T   "editeur_run": ${editeur},\nT   "extension_run": ${extension}\n`;

// L'éditeur se construit dans le dépôt de l'agent : son commit n'est que dans le nom du run.
const editeur = (id, commit, plus = {}) => run(id, TETE_KUA, { head_branch: "kua", display_title: `Kua - editeur ${commit}`, ...plus });

// Extension et éditeur déjà construits pour les têtes ; pas d'assemblage.
function etatDeBase() {
  return {
    prochain: 500, lancements: {}, rapports: {}, journaux: {},
    refs: { [`${AGENT} ${BRANCHE}`]: TETE, [`${AGENT} kua`]: TETE_KUA, [`${EDITEUR} kua`]: TETE_EDITEUR },
    contenus: { [`packages/core/src/global.ts@${TETE}`]: 'const app = "kua" // kua_change\n', [`kua/ecran/mesurer-coque.mjs@${TETE_KUA}`]: readFileSync(BANC, "utf8") },
    runs: { [EXT]: [run(100, TETE)], [EDI]: [editeur(200, TETE_EDITEUR)], [ASS]: [], [ECR]: [] },
    artefacts: { 100: [artefact(100, "kua-agent-darwin-x64")], 200: [artefact(200, "Kua-darwin-x64.zip"), artefact(201, "controle-editeur")] },
  };
}

function jouer(etat, args, env = {}) {
  const racine = mkdtempSync(join(tmpdir(), "essai-github-"));
  racines.push(racine);
  mkdirSync(join(racine, "bin"));
  writeFileSync(join(racine, "bin", "gh"), FAUX_GH, { mode: 0o755 });
  const fichier = join(racine, "etat.json");
  writeFileSync(fichier, JSON.stringify(etat));
  const sortie = join(racine, "sortie");
  const complets = args ?? [BRANCHE, SCENARIO, "--sortie", sortie];
  const r = spawnSync("/bin/bash", [COMMANDE, ...complets], {
    encoding: "utf8", timeout: 300_000,
    env: { ...process.env, PATH: [join(racine, "bin"), dirname(process.execPath), process.env.PATH].join(delimiter), FAUX_ETAT: fichier, KUA_SONDAGE_S: "0", KUA_BANC_LOCAL: "", ...env },
  });
  const appels = existsSync(`${fichier}.log`) ? readFileSync(`${fichier}.log`, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  const lancements = appels.filter((a) => a[0] === "workflow").map((a) => a[2]);
  return { code: r.status, texte: r.stdout + r.stderr, appels, lancements, sortie, etat: JSON.parse(readFileSync(fichier, "utf8")) };
}
const entree = (r, workflow, nom) => r.appels.find((a) => a[0] === "workflow" && a[2] === workflow)?.find((a) => a.startsWith(`${nom}=`))?.slice(nom.length + 1);

test("runs réussis réutilisés : seuls l'assemblage et l'écran sont lancés, VERT rapatrié", () => {
  const r = jouer(etatDeBase());
  assert.equal(r.code, 0, r.texte);
  assert.deepEqual(r.lancements, ["kua-assembler.yml", "kua-ecran.yml"]);
  assert.equal(entree(r, "kua-assembler.yml", "editeur_run"), "200");
  assert.equal(entree(r, "kua-assembler.yml", "extension_run"), "100");
  assert.equal(entree(r, "kua-ecran.yml", "assembler_run"), "500");
  assert.equal(entree(r, "kua-ecran.yml", "agent_commit"), TETE);
  assert.equal(entree(r, "kua-ecran.yml", "editeur_commit"), TETE_EDITEUR);
  assert.match(r.texte, /VERT/);
  assert.ok(r.texte.includes(join(r.sortie, "rapport.html")));
  assert.deepEqual(readdirSync(r.sortie).sort(), ["etape-1.png", "rapport.html", "rapport.json"]);
});

test("aucune application n'est téléchargée : le seul artefact lu est le compte rendu", () => {
  const r = jouer(etatDeBase());
  const zips = r.appels.flat().filter((a) => /\/zip$/.test(a));
  assert.deepEqual(zips, [`repos/${AGENT}/actions/artifacts/1501/zip`]);
});

test("branche dont le moteur s'appelle encore kilo : refusée, rien n'est lancé", () => {
  const etat = etatDeBase();
  etat.contenus[`packages/core/src/global.ts@${TETE}`] = 'const app = "kilo" // kilocode_change\n';
  const r = jouer(etat);
  assert.equal(r.code, 2, r.texte);
  assert.match(r.texte, /noms « kua »/);
  assert.deepEqual(r.lancements, []);
});

test("branche inconnue : INDÉTERMINÉ ; nom de branche ou arguments faux : refusés sans appel", () => {
  assert.equal(jouer(etatDeBase(), ["feature/absente", SCENARIO]).code, 3);
  for (const args of [[], [BRANCHE], ["a b", SCENARIO], ["-x", SCENARIO], ["a/../b", SCENARIO], [BRANCHE, SCENARIO, "--inconnue"], ["--dernier"]]) {
    const r = jouer(etatDeBase(), args);
    assert.equal(r.code, 2, `${args.join(" ")} : ${r.texte}`);
    assert.equal(r.appels.length, 0);
  }
});

test("scénario refusé avant tout lancement", () => {
  const racine = mkdtempSync(join(tmpdir(), "essai-scenario-"));
  racines.push(racine);
  const scenario = join(racine, "s.json");
  writeFileSync(scenario, '{"titre":"t","etapes":[]}');
  const r = jouer(etatDeBase(), [BRANCHE, scenario]);
  assert.equal(r.code, 2, r.texte);
  assert.equal(r.appels.length, 0);
});

test("banc local différent du banc publié : refus ; identique : la vérification continue", () => {
  const etat = etatDeBase();
  assert.equal(jouer(etat, undefined, { KUA_BANC_LOCAL: BANC }).code, 0);
  etat.contenus[`kua/ecran/mesurer-coque.mjs@${TETE_KUA}`] += "// autre\n";
  const r = jouer(etat, undefined, { KUA_BANC_LOCAL: BANC });
  assert.equal(r.code, 2, r.texte);
  assert.match(r.texte, /banc/);
  assert.deepEqual(r.lancements, []);
  assert.equal(jouer(etatDeBase(), undefined, { KUA_BANC_LOCAL: "/absent" }).code, 2);
});

test("run d'extension d'un autre commit ignoré ; run en cours pour ce commit attendu", () => {
  const autre = etatDeBase();
  autre.runs[EXT] = [run(100, "b".repeat(40))];
  assert.deepEqual(jouer(autre).lancements, ["kua-extension.yml", "kua-assembler.yml", "kua-ecran.yml"]);
  const enRoute = etatDeBase();
  enRoute.runs[EXT] = [run(100, TETE, enCours(2))];
  const r = jouer(enRoute);
  assert.equal(r.code, 0, r.texte);
  assert.deepEqual(r.lancements, ["kua-assembler.yml", "kua-ecran.yml"]);
});

test("artefact expiré, ou controle-editeur seul : le run est relancé", () => {
  const etat = etatDeBase();
  etat.artefacts[100] = [artefact(100, "kua-agent-darwin-x64", true)];
  etat.artefacts[200] = [artefact(200, "controle-editeur")];
  const r = jouer(etat);
  assert.equal(r.code, 0, r.texte);
  assert.deepEqual([...r.lancements].sort(), ["kua-assembler.yml", "kua-ecran.yml", "kua-editeur.yml", "kua-extension.yml"]);
});

test("éditeur jamais construit : lancé ici avec son commit, et son dépôt n'est lu que pour sa tête", () => {
  const etat = etatDeBase();
  etat.runs[EDI] = [];
  const r = jouer(etat);
  assert.equal(r.code, 0, r.texte);
  assert.deepEqual(r.lancements, ["kua-editeur.yml", "kua-assembler.yml", "kua-ecran.yml"]);
  const lancement = r.appels.find((a) => a[2] === "kua-editeur.yml");
  assert.equal(lancement[lancement.indexOf("-R") + 1], AGENT);
  assert.equal(lancement[lancement.indexOf("--ref") + 1], "kua");
  assert.equal(entree(r, "kua-editeur.yml", "commit"), TETE_EDITEUR);
  assert.equal(entree(r, "kua-assembler.yml", "editeur_run"), "500");
  assert.deepEqual(r.appels.flat().filter((a) => a.startsWith(`repos/${EDITEUR}/`)), [`repos/${EDITEUR}/git/ref/heads/kua`]);
});

for (const [nom, autre] of [
  ["d'un autre commit", editeur(200, "b".repeat(40))],
  ["au nom sans commit complet", editeur(200, TETE_EDITEUR.slice(0, 10))],
  ["au nom suivi d'autre chose", editeur(200, `${TETE_EDITEUR} bis`)],
  ["d'une autre branche que kua", editeur(200, TETE_EDITEUR, { head_branch: "feature/x" })],
  ["échoué", editeur(200, TETE_EDITEUR, { conclusion: "failure" })],
]) {
  test(`run d'éditeur ${nom} : jamais réutilisé, l'éditeur est construit`, () => {
    const etat = etatDeBase();
    etat.runs[EDI] = [autre];
    const r = jouer(etat);
    assert.equal(r.code, 0, r.texte);
    assert.deepEqual(r.lancements, ["kua-editeur.yml", "kua-assembler.yml", "kua-ecran.yml"]);
    assert.equal(entree(r, "kua-assembler.yml", "editeur_run"), "500");
  });
}

test("run d'éditeur en cours pour ce commit : attendu, pas relancé", () => {
  const etat = etatDeBase();
  etat.runs[EDI] = [editeur(201, "b".repeat(40)), editeur(200, TETE_EDITEUR, enCours(2))];
  const r = jouer(etat);
  assert.equal(r.code, 0, r.texte);
  assert.deepEqual(r.lancements, ["kua-assembler.yml", "kua-ecran.yml"]);
  assert.equal(entree(r, "kua-assembler.yml", "editeur_run"), "200");
});

test("l'éditeur lancé par une autre session, pour un autre commit, n'est pas pris pour le sien", () => {
  const etat = etatDeBase();
  etat.runs[EDI] = [];
  etat.lancements["kua-editeur.yml"] = { intrus: { id: 700, display_title: `Kua - editeur ${"b".repeat(40)}` } };
  const r = jouer(etat);
  assert.equal(r.code, 0, r.texte);
  assert.equal(entree(r, "kua-assembler.yml", "editeur_run"), "500");
});

for (const [nom, preparer, mot] of [
  ["liste illisible", (etat) => { etat.illisible = "kua-editeur.yml"; }, /runs de kua-editeur\.yml illisibles/],
  ["run lancé au nom inattendu", (etat) => { etat.runs[EDI] = []; etat.lancements["kua-editeur.yml"] = { run: { display_title: "Kua - editeur kua" } }; }, /introuvable/],
  ["construction échouée", (etat) => { etat.runs[EDI] = [editeur(200, TETE_EDITEUR, enCours(0, "failure"))]; }, new RegExp(`éditeur a échoué, run 200 .*${AGENT}/actions/runs/200`)],
]) {
  test(`éditeur, ${nom} : INDÉTERMINÉ, rien n'est assemblé`, () => {
    const etat = etatDeBase();
    preparer(etat);
    const r = jouer(etat);
    assert.equal(r.code, 3, r.texte);
    assert.match(r.texte, mot);
    assert.ok(!r.lancements.includes("kua-assembler.yml"));
  });
}

test("construction qui échoue : INDÉTERMINÉ, rien d'autre n'est lancé", () => {
  const etat = etatDeBase();
  etat.runs[EXT] = [run(100, TETE, enCours(0, "failure"))];
  const r = jouer(etat);
  assert.equal(r.code, 3, r.texte);
  assert.match(r.texte, /run 100/);
  assert.deepEqual(r.lancements, []);
});

test("assemblage réutilisé seulement s'il porte ces deux runs", () => {
  const bon = etatDeBase();
  bon.runs[ASS] = [run(300, TETE_KUA, { head_branch: "kua" })];
  bon.artefacts[300] = [artefact(300, "Kua-darwin-x64-assemble.zip")];
  bon.journaux[300] = notes(200, 100);
  const r = jouer(bon);
  assert.deepEqual(r.lancements, ["kua-ecran.yml"], r.texte);
  assert.equal(entree(r, "kua-ecran.yml", "assembler_run"), "300");
  for (const journal of [notes(200, 1001), notes(2001, 100), undefined]) {
    bon.journaux[300] = journal;
    assert.deepEqual(jouer(bon).lancements, ["kua-assembler.yml", "kua-ecran.yml"], String(journal));
  }
});

test("l'assemblage d'une autre session, fini en même temps, n'est pas pris pour le sien", () => {
  const etat = etatDeBase();
  etat.runs[ASS] = [run(300, TETE_KUA, { head_branch: "kua", ...enCours(1) })];
  etat.artefacts[300] = [artefact(300, "Kua-darwin-x64-assemble.zip")];
  etat.journaux[300] = notes(999, 998);
  const r = jouer(etat);
  assert.equal(r.code, 0, r.texte);
  assert.equal(entree(r, "kua-ecran.yml", "assembler_run"), "500");
});

test("le run d'écran d'une autre session, même commit et plus récent, est ignoré", () => {
  const etat = etatDeBase();
  etat.lancements["kua-ecran.yml"] = { intrus: { id: 400, display_title: `Kua - ecran ${TETE} 20990101T000000Z-ffffffff` } };
  const r = jouer(etat);
  assert.equal(r.code, 0, r.texte);
  assert.ok(!r.appels.flat().some((a) => /runs\/400/.test(a)));
});

for (const [nom, rapport, fin, code, mot] of [
  ["rouge : code 1, compte rendu rapatrié", { verdict: "ROUGE", etapes: [{ mode: "agent-fil", statut: "echec" }, { mode: "agent-refus", statut: "non-jouee" }] }, "failure", 1, /ROUGE/],
  ["indéterminé : code 3", { verdict: "INDÉTERMINÉ", indetermine: "x", etapes: [] }, "failure", 3, /INDÉTERMINÉ/],
  ["rapport vert mais run rouge : jamais vert", {}, "failure", 3, /INDÉTERMINÉ/],
  ["rapport vert d'un autre lancement", { lieu: { ou: "github", run: 502, lancement: "autre-lancement" } }, "success", 3, /INDÉTERMINÉ/],
  ["rapport vert d'un autre commit", { versions: { agent: "b".repeat(40), editeur: TETE_EDITEUR } }, "success", 3, /INDÉTERMINÉ/],
  ["rapport qui se dit vert avec une étape en échec", { etapes: [{ mode: "agent-fil", statut: "echec" }] }, "success", 3, /INDÉTERMINÉ/],
]) {
  test(`compte rendu ${nom}`, () => {
    const etat = etatDeBase();
    etat.lancements["kua-ecran.yml"] = { rapport, run: { fin } };
    const r = jouer(etat);
    assert.equal(r.code, code, r.texte);
    assert.match(r.texte, mot);
    assert.ok(existsSync(join(r.sortie, "rapport.html")));
  });
}

test("aucun compte rendu déposé : INDÉTERMINÉ, et l'ancien du dossier n'est pas montré", () => {
  const etat = etatDeBase();
  etat.lancements["kua-ecran.yml"] = { rapport: null, run: { fin: "failure" } };
  const racine = mkdtempSync(join(tmpdir(), "essai-sortie-"));
  racines.push(racine);
  writeFileSync(join(racine, "rapport.html"), "ancien");
  const r = jouer(etat, [BRANCHE, SCENARIO, "--sortie", racine]);
  assert.equal(r.code, 3, r.texte);
  assert.ok(!existsSync(join(racine, "rapport.html")));
});

test("attente bornée : un run qui ne finit jamais rend INDÉTERMINÉ", () => {
  const etat = etatDeBase();
  etat.runs[EXT] = [run(100, TETE, enCours(1000))];
  const r = jouer(etat, undefined, { KUA_SONDAGES_MAX: "3" });
  assert.equal(r.code, 3, r.texte);
  assert.match(r.texte, /sans fin/);
});

// Un compte rendu sorti en partie n'est pas un compte rendu ; un compte rendu sans image (refus avant l'ouverture) en est un.
for (const [nom, args] of [["une vérification lancée", null], ["--dernier", ["--dernier", BRANCHE]]]) {
  test(`compte rendu extrait en partie, ${nom} : jamais un succès`, () => {
    const etat = args ? avecDernier() : etatDeBase();
    etat.zipAbime = true;
    const racine = mkdtempSync(join(tmpdir(), "essai-partiel-"));
    racines.push(racine);
    const r = jouer(etat, args ?? [BRANCHE, SCENARIO, "--sortie", racine]);
    assert.equal(r.code, 3, r.texte);
    assert.match(r.texte, /compte rendu/);
    assert.ok(!existsSync(join(racine, "rapport.json")), "un compte rendu incomplet est resté");
  });
}

test("--dernier : un compte rendu sans image est accepté", () => {
  const etat = avecDernier();
  etat.zipSansImage = true;
  const r = jouer(etat, ["--dernier", BRANCHE]);
  assert.equal(r.code, 0, r.texte);
});

// --dernier : ne lance rien, juge le dernier run d'écran de la tête actuelle.
function avecDernier(plusRapport = {}, plusRun = {}, commit = TETE) {
  const etat = etatDeBase();
  etat.runs[ECR] = [run(400, TETE_KUA, { head_branch: "kua", display_title: `Kua - ecran ${commit} jeton-essai-1`, ...plusRun })];
  etat.artefacts[400] = [artefact(400, "ecran-kua")];
  etat.rapports[1400] = {
    verdict: "VERT", indetermine: null, lieu: { ou: "github", run: 400, lancement: "jeton-essai-1" }, versions: { agent: commit, editeur: TETE_EDITEUR },
    etapes: [{ mode: "agent-fil", statut: "reussi" }, { mode: "agent-refus", statut: "reussi", refus: true }], ...plusRapport,
  };
  return etat;
}

test("--dernier : 0 pour un rapport vert de la tête actuelle, sans rien lancer", () => {
  const r = jouer(avecDernier(), ["--dernier", BRANCHE]);
  assert.equal(r.code, 0, r.texte);
  assert.deepEqual(r.lancements, []);
});

for (const [nom, etat] of [
  ["un ancien commit", avecDernier({}, {}, "b".repeat(40))],
  ["un rapport d'un ancien commit sous le titre de la tête", avecDernier({ versions: { agent: "b".repeat(40), editeur: TETE_EDITEUR } })],
  ["un run rouge", avecDernier({ verdict: "ROUGE" }, { conclusion: "failure" })],
  ["un run encore en cours", avecDernier({}, enCours(9))],
  ["un run lancé depuis une autre branche que kua", avecDernier({}, { head_branch: "feature/x" })],
  ["un vert sans agent-fil", avecDernier({ etapes: [{ mode: "hauteurs", statut: "reussi" }, { mode: "agent-refus", statut: "reussi", refus: true }] })],
  ["un vert sans refus", avecDernier({ etapes: [{ mode: "agent-fil", statut: "reussi" }, { mode: "agent-accord", statut: "reussi" }] })],
  ["aucun run", etatDeBase()],
]) {
  test(`--dernier refuse ${nom}`, () => {
    const r = jouer(etat, ["--dernier", BRANCHE]);
    assert.ok([1, 3].includes(r.code), `${r.code} ${r.texte}`);
    assert.deepEqual(r.lancements, []);
  });
}

test("--dernier : un vert plus ancien ne cache pas un rouge plus récent du même commit", () => {
  const etat = avecDernier();
  etat.runs[ECR].unshift(run(401, TETE_KUA, { head_branch: "kua", display_title: `Kua - ecran ${TETE} jeton-essai-2`, conclusion: "failure" }));
  assert.ok([1, 3].includes(jouer(etat, ["--dernier", BRANCHE]).code));
});

test("--dernier avec des modes : 0 seulement si chacun a réussi dans le compte rendu", () => {
  assert.equal(jouer(avecDernier(), ["--dernier", BRANCHE, "agent-fil", "agent-refus"]).code, 0);
  const r = jouer(avecDernier(), ["--dernier", BRANCHE, "agent-noms"]);
  assert.equal(r.code, 3, r.texte);
  assert.match(r.texte, /il manque : agent-noms/);
  assert.deepEqual(r.lancements, []);
});

test("--dernier : un mode mal écrit est refusé sans appel", () => {
  for (const mode of ["--agent", "a b", "", "Agent;ls"]) assert.equal(jouer(avecDernier(), ["--dernier", BRANCHE, mode]).code, 2, mode);
});
