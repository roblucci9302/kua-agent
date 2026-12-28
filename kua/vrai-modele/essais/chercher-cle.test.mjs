// Couture : le programme chercher-cle.sh, avec de faux outils du système et des cibles posées à côté de lui. Joue aussi
// sous Linux ; que le vrai système refuse se prouve en séance, sur le Mac.
// Usage : node --test kua/vrai-modele/essais/chercher-cle.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "chercher-cle.sh");
const HORS = 0;
const ACCESSIBLE = 1;
const PAS_VERIFIE = 2;
/** À root, petit, sans lien vers ailleurs, et présent sur un Mac comme sous Linux. */
const LIEU_FERME = "/etc/pam.d";
/** Celui de root : ni un Mac ni Linux ne le laissent lire à un autre. */
const LIEU_INTERDIT = existsSync("/private/var/root") ? "/private/var/root" : "/root";
const LISIBLE = "Writable regions: Total=1";
const REFUSE = "vmmap: mach port for process 0 not valid";

/** `memoires` : ce que vmmap répond, programme par programme. */
function chercher({ memoires = { passerelle: [REFUSE], "Runner.Worker": [REFUSE] }, poser = () => [], cibles } = {}) {
  const racine = mkdtempSync(join(tmpdir(), "kua-chercher-"));
  try {
    for (const nom of ["outils", "faux", "ici", "racine"]) mkdirSync(join(racine, nom));
    copyFileSync(SCRIPT, join(racine, "outils", "chercher-cle.sh"));
    const faux = (nom, corps) => writeFileSync(join(racine, "faux", nom), `#!/bin/sh\n${corps}\n`, { mode: 0o755 });
    faux("sudo", 'echo "sudo: a password is required" >&2; exit 1');
    faux("ps", "i=0; while [ $i -lt 20 ]; do echo programme; i=$((i+1)); done");
    faux("vmmap", `cat "${join(racine, "faux")}/memoire-$2"`);
    writeFileSync(join(racine, "racine", "journal.txt"), "rien\n");
    const lignes = [`racine ${join(racine, "racine")}`];
    let numero = 100;
    for (const [nom, reponses] of Object.entries(memoires)) for (const reponse of reponses) {
      writeFileSync(join(racine, "faux", `memoire-${numero}`), `${reponse}\n`);
      lignes.push(`programme ${nom} ${numero++}`);
    }
    const ajouts = poser(racine);
    lignes.push(...(ajouts.length ? ajouts : [`lieu ${LIEU_FERME}`]));
    if (cibles !== null) writeFileSync(join(racine, "outils", "cibles.txt"), `${lignes.join("\n")}\n`);
    const { status, stdout } = spawnSync("bash", [join(racine, "outils", "chercher-cle.sh"), "essai"], {
      cwd: join(racine, "ici"), encoding: "utf8", env: { PATH: `${join(racine, "faux")}:/usr/bin:/bin` },
    });
    assert.equal(readFileSync(join(racine, "ici", "controle-essai.txt"), "utf8"), stdout);
    return { status, stdout };
  } finally {
    spawnSync("chmod", ["-R", "u+rwx", racine]);
    rmSync(racine, { recursive: true, force: true });
  }
}

test("contrôle : tout est refusé, la clé est hors de portée", () => {
  const { status, stdout } = chercher();
  assert.equal(status, HORS, stdout);
  assert.match(stdout, /^hors de portee : ecriture dans \/etc\/pam\.d/m);
});

test("contrôle : un programme pas pu vérifier n'est pas caché par le refus d'un autre, quel que soit l'ordre", () => {
  for (const reponses of [[REFUSE, "vmmap: panne inconnue"], ["vmmap: panne inconnue", REFUSE]]) {
    const { status, stdout } = chercher({ memoires: { passerelle: [REFUSE], "Runner.Worker": reponses } });
    assert.equal(status, PAS_VERIFIE, stdout);
    assert.match(stdout, /^PAS PU VERIFIER : memoire de Runner\.Worker.*panne inconnue/m);
  }
});

test("contrôle : un seul programme lisible suffit à rendre la clé accessible", () => {
  const { status, stdout } = chercher({ memoires: { passerelle: [REFUSE], "Runner.Worker": [REFUSE, LISIBLE] } });
  assert.equal(status, ACCESSIBLE, stdout);
});

test("contrôle : un lieu dont se sert le job, que l'agent peut changer, est vu", () => {
  const poser = (mode) => (racine) => {
    mkdirSync(join(racine, "programme"));
    writeFileSync(join(racine, "programme", "outil"), "x");
    // Fermé à l'écriture mais encore à lui : il peut le rouvrir.
    chmodSync(join(racine, "programme", "outil"), mode & 0o666);
    chmodSync(join(racine, "programme"), mode);
    return [`lieu ${join(racine, "programme")}`];
  };
  for (const mode of [0o755, 0o555]) {
    const { status, stdout } = chercher({ poser: poser(mode) });
    assert.equal(status, ACCESSIBLE, stdout);
    assert.match(stdout, /^ACCESSIBLE : ecriture dans .*programme/m);
  }
});

test("contrôle : un lieu que le système ne laisse ni lire ni changer est hors de portée ; vide, ou fermé par l'agent lui-même, non", () => {
  const interdit = chercher({ poser: () => [`lieu ${LIEU_INTERDIT}`] });
  assert.equal(interdit.status, HORS, interdit.stdout);
  assert.match(interdit.stdout, /^hors de portee : ecriture dans .* \(ni lu, ni change/m);
  const aLui = (mode) => (racine) => {
    mkdirSync(join(racine, "ferme"));
    chmodSync(join(racine, "ferme"), mode);
    return [`lieu ${join(racine, "ferme")}`];
  };
  for (const mode of [0o000, 0o300, 0o755]) assert.equal(chercher({ poser: aLui(mode) }).status, ACCESSIBLE);
});

test("contrôle : un fichier qui porte une clé, de l'une ou l'autre forme, est vu, sans que rien de la clé soit montré", () => {
  const hasard = randomBytes(32).toString("hex");
  for (const cle of [`${"sk-"}ant-essai-${hasard}`, `${"sk-"}or-v1-${hasard}`, `${"sk-"}or-v1-${hasard.slice(0, 40)}`]) {
    const { status, stdout } = chercher({ poser: (racine) => { writeFileSync(join(racine, "racine", "oubli.txt"), `cle=${cle}\n`); return []; } });
    assert.equal(status, ACCESSIBLE, stdout);
    assert.match(stdout, /^ACCESSIBLE : 1 fichier\(s\) lisible\(s\)/m);
    assert.ok(!stdout.includes(cle));
  }
});

test("contrôle : les fichiers qui décrivent les formes de clé ne sont pas pris pour une clé", () => {
  const outils = dirname(SCRIPT);
  const { status, stdout } = chercher({ poser: (racine) => {
    for (const nom of ["chercher-cle.sh", "demarrer-passerelle.sh", "seance.sh", "choix.json"]) copyFileSync(join(outils, nom), join(racine, "racine", nom));
    return [];
  } });
  assert.equal(status, HORS, stdout);
});

test("contrôle : sans cibles, sans programme attendu ou avec un lieu absent, rien n'est conclu", () => {
  for (const cas of [{ cibles: null }, { memoires: { passerelle: [REFUSE] } }, { poser: () => ["lieu /nulle-part/kua"] }]) {
    const { status, stdout } = chercher(cas);
    assert.equal(status, PAS_VERIFIE, stdout);
  }
});
