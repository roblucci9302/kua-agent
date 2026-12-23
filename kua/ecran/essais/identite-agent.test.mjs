// Identité de l'agent (M2) : le banc et integrer_agent.sh la lisent dans l'application et dans la VSIX, n'admettent
// que nos identifiants et nos versions, et un seul agent par application. Kua n'est jamais lancé : la fausse
// application n'a pas d'exécutable, et le banc le dit seulement une fois l'agent admis.
// Usage : node --test kua/ecran/essais/identite-agent.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const ICI = dirname(fileURLToPath(import.meta.url));
const BANC = join(ICI, "..", "mesurer-coque.mjs");
const INTEGRER = join(ICI, "..", "..", "integrer_agent.sh");
const EXTENSIONS = join("Contents", "Resources", "app", "extensions");
const racines = [];
after(() => racines.forEach((r) => rmSync(r, { recursive: true, force: true })));

const neuf = () => {
  const racine = mkdtempSync(join(tmpdir(), "essai-identite-"));
  racines.push(racine);
  return racine;
};
const ecrireManifeste = (dossier, identite) => {
  const [, publisher, name, version] = /^([^.]+)\.([^@]+)@(.+)$/.exec(identite);
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, "package.json"), JSON.stringify({ publisher, name, version }));
};
// Une application par liste « dossier → identité du manifeste ».
const application = (agents = {}) => {
  const app = join(neuf(), "Kua.app");
  mkdirSync(join(app, EXTENSIONS), { recursive: true });
  for (const [dossier, identite] of Object.entries(agents)) ecrireManifeste(join(app, EXTENSIONS, dossier), identite);
  return app;
};
const vsix = (identite) => {
  const racine = neuf();
  ecrireManifeste(join(racine, "extension"), identite);
  assert.equal(spawnSync("zip", ["-qr", "agent.vsix", "extension"], { cwd: racine }).status, 0);
  return join(racine, "agent.vsix");
};
const banc = (app, mode) => spawnSync(process.execPath, [BANC, app, mode], { encoding: "utf8", timeout: 30_000 });
const integrer = (app, archive) => spawnSync("bash", [INTEGRER, app, archive], { encoding: "utf8" });

const ADMISES = ["kua.agent@7.8.40-kua.4", "kilocode.kilo-code@7.8.40-kua.3"];
const REFUSEES = ["kilocode.kilo-code@7.8.40", "kua.agent@7.8.41-kua.1", "kua.agent@7.8.40-kua.4b", "kua.autre@7.8.40-kua.4"];
const dossierDe = (identite) => identite.split("@")[0];

for (const identite of ADMISES) {
  test(`admise : ${identite}`, () => {
    const lu = banc(application({ [dossierDe(identite)]: identite }), "agent");
    assert.ok(lu.stdout.includes(`agent : ${identite}`), lu.stdout + lu.stderr);
    assert.match(lu.stderr, /exécutable introuvable/);
    const app = application();
    const pose = integrer(app, vsix(identite));
    assert.equal(pose.status, 0, pose.stderr);
    assert.ok(existsSync(join(app, EXTENSIONS, dossierDe(identite), "package.json")));
  });
}

for (const identite of REFUSEES) {
  test(`refusée : ${identite}`, () => {
    const lu = banc(application({ [dossierDe(identite)]: identite }), "agent");
    assert.equal(lu.status, 2);
    assert.match(lu.stderr, /agent inattendu|aucun agent connu/);
    const app = application();
    const pose = integrer(app, vsix(identite));
    assert.equal(pose.status, 1);
    assert.match(pose.stderr, /Agent inattendu/);
    assert.ok(!existsSync(join(app, EXTENSIONS, dossierDe(identite))));
  });
}

test("un dossier dont le manifeste dit autre chose est refusé", () => {
  const lu = banc(application({ "kua.agent": "kilocode.kilo-code@7.8.40-kua.3" }), "agent");
  assert.equal(lu.status, 2);
  assert.match(lu.stderr, /agent inattendu/);
});

test("deux agents dans l'application : refusés par le banc, et integrer_agent.sh n'en pose pas un second", () => {
  const lu = banc(application(Object.fromEntries(ADMISES.map((i) => [dossierDe(i), i]))), "agent");
  assert.equal(lu.status, 2);
  assert.match(lu.stderr, /plusieurs agents/);
  const pose = integrer(application({ [dossierDe(ADMISES[1])]: ADMISES[1] }), vsix(ADMISES[0]));
  assert.equal(pose.status, 1);
  assert.match(pose.stderr, /deja present/);
});

test("application sans agent : refusée pour un mode de l'agent, admise pour la coque", () => {
  const lu = banc(application(), "agent-fil");
  assert.equal(lu.status, 2);
  assert.match(lu.stderr, /aucun agent connu/);
  assert.match(banc(application(), "hauteurs").stderr, /exécutable introuvable/);
});
