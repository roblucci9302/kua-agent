// Gestes quotidiens, dixième série : ce qui se juge sans Kua. Les modes et leurs témoins, le décor de la reprise, le faux
// `gh` et la façon de le placer devant, les scénarios. Usage : node --test kua/ecran/essais/quotidien-10.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q10 from "../quotidien-10.mjs";
import { EXTENSION } from "../quotidien-9.mjs";
import { installerRepriseReglages } from "../reprise-reglages.mjs";

const NOMS = ["agent-reprise-raccourcis-extensions", "agent-demande-de-fusion"];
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

// --- Le faux `gh` ----------------------------------------------------------------------------------------------------
function monter(t) {
  const racine = jetable(t);
  const depot = join(racine, "projet");
  mkdirSync(depot);
  const git = (...args) => execFileSync("git", ["-C", depot, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "copie");
  git("-c", "user.email=banc@exemple.invalid", "-c", "user.name=Banc", "commit", "-q", "--allow-empty", "-m", "x");
  const faux = q10.poserFauxGh(racine);
  const gh = (...args) => spawnSync(join(faux.bin, "gh"), args, { cwd: depot, encoding: "utf8" });
  const tete = git("rev-parse", "HEAD");
  return { racine, faux, gh, tete };
}
const DEPOT_GITHUB = "banc/projet";
const fusion = (tete) => ["pr", "merge", q10.DEMANDE.url, "--squash", "--match-head-commit", tete];

test("faux gh : sans demande déclarée il n'en trouve aucune, puis il la rend, la fusionne et le dit", (t) => {
  const { faux, gh, tete } = monter(t);
  assert.match(gh("--version").stdout, /^gh version /);
  const aucune = gh("pr", "view", "copie", "--json", "number");
  assert.equal(aucune.status, 1);
  assert.match(aucune.stderr, /no pull requests found/);
  faux.declarer({ branche: "copie", tete, base: tete });
  for (const args of [["pr", "view", "copie", "--json", "number"], ["pr", "view", "--json", "number"]]) {
    const vue = JSON.parse(gh(...args).stdout);
    assert.deepEqual([vue.number, vue.state, vue.headRefName, vue.headRefOid, vue.mergeStateStatus], [q10.DEMANDE.numero, "OPEN", "copie", tete, "CLEAN"]);
  }
  assert.equal(gh("pr", "view", "main", "--json", "number").status, 1);
  const depot = JSON.parse(gh("repo", "view", "--json", "owner,name").stdout);
  assert.equal(`${depot.owner.login}/${depot.name}`, DEPOT_GITHUB);
  assert.equal(depot.viewerPermission, "ADMIN");
  assert.deepEqual(JSON.parse(gh("api", `repos/${DEPOT_GITHUB}`).stdout), { allow_auto_merge: false });
  assert.deepEqual(JSON.parse(gh("pr", "checks", "7", "--json", "name").stdout), []);
  const fils = JSON.parse(gh("api", "graphql", "-f", "query=query { reviewThreads }").stdout).data.repository.pullRequest;
  assert.deepEqual([fils.headRefOid, fils.reviewThreads.totalCount], [tete, 0]);
  assert.equal(gh(...fusion("0".repeat(40))).status, 1);
  assert.equal(gh(...fusion(tete)).status, 0);
  assert.equal(JSON.parse(gh("pr", "view", "copie", "--json", "state").stdout).state, "MERGED");
  assert.deepEqual(JSON.parse(gh("pr", "list", "--state", "open", "--json", "number").stdout), []);
  assert.equal(q10.fusionRecue(faux.journal()), true);
});

test("faux gh : ce qu'il ne connaît pas est refusé, noté, et ne ressemble pas à un champ inconnu", (t) => {
  const { faux, gh } = monter(t);
  const refus = gh("auth", "token");
  assert.equal(refus.status, 1);
  assert.equal(refus.stdout, "");
  // Ces mots feraient croire à Kua que GitHub ne connaît pas un champ.
  assert.doesNotMatch(refus.stderr, /unknown|does(n't| not) exist|not accessible|insufficient|forbidden|no pull requests|Could not resolve/i);
  assert.deepEqual(faux.journal().map((l) => [l.args.join(" "), l.refus]), [["auth token", true]]);
  assert.equal(q10.fusionRecue(faux.journal()), false);
});

test("faux gh : le témoin accepte la fusion et garde la demande ouverte", (t) => {
  const { faux, gh, tete } = monter(t);
  faux.declarer({ branche: "copie", tete, base: tete, garder: true });
  assert.equal(gh(...fusion(tete)).status, 0);
  assert.equal(JSON.parse(gh("pr", "view", "copie", "--json", "state").stdout).state, "OPEN");
  assert.equal(q10.fusionRecue(faux.journal()), true);
  assert.equal(q10.relueApresFusion(faux.journal()), true);
});

test("faux gh : la demande se lit par son adresse, même sous un autre nom de branche", (t) => {
  const { faux, gh, tete } = monter(t);
  assert.equal(gh("pr", "view", q10.DEMANDE.url, "--json", "state").status, 1);
  faux.declarer({ branche: "ancien-nom", tete, base: tete });
  assert.equal(gh("pr", "view", "copie", "--json", "state").status, 1);
  assert.equal(JSON.parse(gh("pr", "view", q10.DEMANDE.url, "--json", "state").stdout).state, "OPEN");
});

test("faux gh : la relecture après la fusion ne compte que si elle la suit", () => {
  const vue = { args: ["pr", "view", "copie"], code: 0 };
  const fusionnee = { args: fusion("a"), code: 0 };
  assert.equal(q10.relueApresFusion([vue, fusionnee]), false);
  assert.equal(q10.relueApresFusion([vue, fusionnee, vue]), true);
  const daté = (l, le) => ({ ...l, le });
  assert.deepEqual(q10.suiteDeLaFusion([daté(vue, 0), daté(fusionnee, 1000), daté(vue, 3000)]), ["+0 s pr merge (0)", "+2 s pr view (0)"]);
  assert.deepEqual(q10.suiteDeLaFusion([vue]), []);
  assert.equal(q10.fusionRecue([{ args: fusion("a"), code: 1 }]), false);
});

test("faux gh : il passe devant dans le PATH de l'application, sans jeton ni réglage de la machine", (t) => {
  const { racine, faux } = monter(t);
  const env = { PATH: "/usr/local/bin:/usr/bin:/bin", GH_TOKEN: "x", GITHUB_TOKEN: "y" };
  const ajouts = faux.environnement(env);
  assert.equal(ajouts.PATH, `${faux.bin}${delimiter}${env.PATH}`);
  assert.deepEqual([ajouts.GH_TOKEN, ajouts.GITHUB_TOKEN, ajouts.SHELL], ["", "", "/bin/zsh"]);
  for (const chemin of [faux.bin, ajouts.ZDOTDIR, ajouts.GH_CONFIG_DIR]) assert.ok(chemin.startsWith(racine), chemin);
});

// Kua relit le PATH du shell de connexion quand un programme manque : path_helper y remet les dossiers du système devant.
test("faux gh : le shell de connexion le trouve encore avant tout autre", { skip: !existsSync("/bin/zsh") && "pas de zsh ici" }, (t) => {
  const { faux } = monter(t);
  const env = { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: process.env.HOME };
  const trouve = execFileSync("/bin/zsh", ["-lc", "command -v gh"], { env: { ...env, ...faux.environnement(env) }, encoding: "utf8" });
  assert.equal(trouve.trim(), join(faux.bin, "gh"));
});

test("quotidien 10 : la fusion ne réussit que reçue par GitHub et montrée à l'écran", () => {
  assert.equal(q10.etatFusion(true, "am-pr-badge am-pr-accent-merged"), q10.FUSION_REUSSIE);
  assert.equal(q10.etatFusion(true, "am-pr-badge am-pr-accent-open"), "GitHub : fusion reçue, écran : ouverte");
  assert.equal(q10.etatFusion(false, "am-pr-badge am-pr-accent-open"), "GitHub : rien reçu, écran : ouverte");
  assert.equal(q10.etatFusion(true, null), "GitHub : fusion reçue, écran : aucune demande");
});

test("quotidien 10 : un témoin qui n'atteint pas son geste dit « pas pu vérifier », jamais rouge ni vert", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
    reprise: { poser: () => ({}), lancer: async () => null, attendreLecture: async () => 1 },
  };
  q10.installerQuotidien10(sans);
  for (const nom of NOMS) await assert.rejects(sans.MESURES[`${nom}-temoin`](null, { etat: { client: { evaluer: async () => false, envoyer: async () => {} } }, modeAgent: { temoin: true } }), sans.EchecDemarrage, nom);
});

test("quotidien 10 : les scénarios jouent les modes, et un témoin chacun", () => {
  assert.deepEqual(modes("quotidien-10"), [NOMS[0], "agent-refus"]);
  assert.deepEqual(modes("quotidien-10-fusion"), [NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-10-reprise"), [`${NOMS[0]}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-10-fusion"), [`${NOMS[1]}-temoin`, "agent-refus"]);
});

// Sur Mac, une question de l'éditeur est une fenêtre du système, hors de la page, sauf avec ce réglage.
test("quotidien 10 : la question sur l'auteur de l'extension est dessinée dans la page", () => {
  const profil = mkdtempSync(join(tmpdir(), "q10-"));
  try {
    const outils = { MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, reprise: {}, EchecDemarrage: class extends Error {} };
    q10.installerQuotidien10(outils);
    outils.MODES_AGENT["agent-reprise-raccourcis-extensions"].preparer({ profil });
    const reglages = JSON.parse(readFileSync(join(profil, "User", "settings.json"), "utf8"));
    assert.deepEqual(reglages, { "kilo-code.new.language": "fr", "window.dialogStyle": "custom" });
  } finally {
    rmSync(profil, { recursive: true, force: true });
  }
});
