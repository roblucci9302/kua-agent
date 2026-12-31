// « Créer une demande de fusion » : ce qui se juge sans Kua. La création chez le faux `gh`, puis le parcours.
// Usage : node --test kua/ecran/essais/quotidien-11.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q10 from "../quotidien-10.mjs";
import * as q11 from "../quotidien-11.mjs";

const NOM = "agent-creer-demande";
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(ICI, ...chemin), "utf8");

function monter(t) {
  const racine = mkdtempSync(join(tmpdir(), "kua-q11-"));
  t.after(() => rmSync(racine, { recursive: true, force: true }));
  const depot = join(racine, "projet");
  mkdirSync(depot);
  const git = (...args) => execFileSync("git", ["-C", depot, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "copie");
  git("-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc", "commit", "-q", "--allow-empty", "-m", "x");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const faux = q10.poserFauxGh(racine);
  const gh = (...args) => spawnSync(join(faux.bin, "gh"), args, { cwd: depot, encoding: "utf8" });
  return { faux, gh, tete: git("rev-parse", "HEAD") };
}
const creation = (base) => ["pr", "create", "--base", base, "--title", "T", "--body-file", "/dev/null"];
const vue = (gh) => gh("pr", "view", "copie", "--json", "number,state,headRefOid,baseRefOid");

test("faux gh : « pr create » enregistre la demande de la branche courante et rend son adresse, une seule fois", (t) => {
  const { gh, tete } = monter(t);
  assert.equal(vue(gh).status, 1);
  const creee = gh(...creation("main"));
  assert.equal(creee.status, 0, creee.stderr);
  assert.equal(creee.stdout.trim(), q10.DEMANDE.url);
  const lue = JSON.parse(vue(gh).stdout);
  assert.deepEqual([lue.number, lue.state, lue.headRefOid, lue.baseRefOid], [q10.DEMANDE.numero, "OPEN", tete, tete]);
  assert.equal(gh(...creation("main")).status, 1);
});

test("faux gh : « pr create » refuse une base absente ou inconnue du dépôt distant", (t) => {
  const { gh } = monter(t);
  for (const args of [["pr", "create", "--title", "T"], creation("ailleurs")]) {
    const refus = gh(...args);
    assert.equal(refus.status, 1, args.join(" "));
    assert.match(refus.stderr, /base absente/);
  }
  assert.equal(vue(gh).status, 1);
});

test("faux gh : le témoin accepte la création et n'enregistre rien", (t) => {
  const { faux, gh } = monter(t);
  faux.perdreLesCreations();
  assert.equal(gh(...creation("main")).status, 0);
  assert.equal(vue(gh).status, 1);
  assert.deepEqual(faux.journal().map((l) => [l.args[1], l.code]), [["create", 0], ["view", 1]]);
});

test("créer une demande : le mode, son témoin et la ligne qu'il doit mettre en écart", () => {
  for (const [mode, temoin] of [[NOM, false], [`${NOM}-temoin`, true]]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
  }
  assert.ok(lire("..", "quotidien-11.mjs").includes("juger(LIGNES_TEMOIN[NOM][0]"));
});

test("créer une demande : le banc emploie le texte du menu et le début de la consigne de Kua", () => {
  const textes = lire("..", "..", "..", "packages", "kilo-vscode", "webview-ui", "src", "kua", "textes.ts");
  assert.ok(textes.includes(`"kua.fusion.creer": "${q11.GESTE}"`));
  const consigne = lire("..", "..", "..", "packages", "kilo-vscode", "src", "kua", "demande-fusion.ts");
  assert.ok(consigne.includes(q11.CONSIGNE));
  const fauxModele = lire("..", "..", "observer", "faux_modele.py");
  assert.ok(fauxModele.includes(`CONSIGNE_DEMANDE = "${q11.CONSIGNE}"`) && fauxModele.includes(q11.FIN));
});

test("créer une demande : reçue une fois vers la base et montrée ouverte, sinon rien n'est réussi", () => {
  const creer = { args: ["pr", "create", "--base", "main", "--title", "T"], code: 0 };
  const vue = { args: ["pr", "view", "copie"], code: 0 };
  const ouverte = { numero: "#7", classes: "am-pr-badge am-pr-accent-open" };
  assert.equal(q11.etatCreation([vue, creer], ouverte), q11.CREATION_REUSSIE);
  assert.equal(q11.etatCreation([creer], null), "GitHub : 1 création vers main, écran : aucune demande");
  assert.equal(q11.etatCreation([creer, creer], ouverte), "GitHub : 2 créations vers main, main, écran : #7 ouverte");
  assert.equal(q11.etatCreation([], ouverte), "GitHub : aucune création, écran : #7 ouverte");
  assert.equal(q11.etatCreation([{ args: ["pr", "create"], code: 1 }], null), "GitHub : 1 création vers aucune base, écran : aucune demande");
  assert.equal(q11.relueApresCreation([vue, creer]), false);
  assert.equal(q11.relueApresCreation([creer, vue]), true);
});

test("créer une demande : la branche n'est poussée qu'au commit de la copie", () => {
  assert.equal(q11.etatPousse(true, "abc", "abc"), q11.POUSSE_REUSSIE);
  assert.equal(q11.etatPousse(true, "", "abc"), "consigne : reçue, branche distante : absente");
  assert.equal(q11.etatPousse(false, "def", "abc"), "consigne : jamais reçue, branche distante : à un autre commit");
});

test("créer une demande : un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q11.installerQuotidien11(sans);
  await assert.rejects(sans.MESURES[`${NOM}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("créer une demande : les scénarios jouent le mode, et un témoin chacun", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("quotidien-11"), [NOM, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-11"), [`${NOM}-temoin`, "agent-refus"]);
});

test("la branche poussée se retrouve même si Kua renomme la copie après le début du parcours", (t) => {
  const racine = mkdtempSync(join(tmpdir(), "kua-q11-"));
  t.after(() => rmSync(racine, { recursive: true, force: true }));
  const [serveur, copie] = [join(racine, "serveur"), join(racine, "copie")];
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git("init", "-q", "--bare", serveur);
  git("init", "-q", "-b", "nom-de-depart", copie);
  git("-C", copie, "-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc", "commit", "-q", "--allow-empty", "-m", "x");
  git("-C", copie, "remote", "add", "origin", serveur);
  assert.equal(q11.tetePoussee(copie), "");
  git("-C", copie, "branch", "-m", "titre-du-banc");
  git("-C", copie, "push", "-q", "origin", "HEAD");
  assert.equal(q11.tetePoussee(copie), git("-C", copie, "rev-parse", "HEAD"));
});
