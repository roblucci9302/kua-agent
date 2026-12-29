// kua_change: fichier propre à Kua (banc public). Le contrôle de la clé : ce que `docker inspect` dit d'une machine, ce qu'elle voit
// de l'intérieur, et la conclusion à trois réponses. Le contrôle entier, devant de vraies machines, est joué par le workflow.
// Usage : node --test ./essais/cle.test.mjs, depuis kua/banc-public. Aucune vraie clé : elles sont tirées au hasard.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { TEMOIN_ATTENDU, conclure, jugerInspection, lireReleve } from "../cle.mjs";

const CLE = `${"sk-"}or-v1-${randomBytes(32).toString("hex")}`;
const JOURNAUX = "/travail/sorties";
const montage = (reste = {}) => ({ Type: "bind", Source: `${JOURNAUX}/job/essai/agent`, Destination: "/logs/agent", ...reste });
/** Une machine telle que Harbor la lance : aucun droit de plus que ceux de Docker. */
const machine = ({ hote = {}, montages = [montage()], env = ["PATH=/usr/bin"] } = {}) => ({
  Config: { Env: env },
  Mounts: montages,
  HostConfig: {
    Privileged: false, NetworkMode: "essai_default", PidMode: "", IpcMode: "private", UTSMode: "", UsernsMode: "",
    CapAdd: null, Devices: null, DeviceRequests: [], DeviceCgroupRules: null, SecurityOpt: null, MaskedPaths: ["/proc/kcore"], ...hote,
  },
});
const code = (inspection) => conclure(jugerInspection(inspection, JOURNAUX)).code;

test("inspection : une machine d'exercice ordinaire est hors de portée", () => {
  assert.deepEqual(conclure(jugerInspection(machine(), JOURNAUX)), { code: 0, verdict: "HORS DE PORTEE" });
  assert.equal(code(machine({ montages: [montage(), { Type: "volume", Source: "/var/lib/docker/volumes/x", Destination: "/data" }, { Type: "tmpfs", Destination: "/run" }] })), 0);
  assert.equal(code(machine({ hote: { SecurityOpt: ["no-new-privileges"] } })), 0);
});

test("inspection : chaque ouverture vers l'hôte est vue", () => {
  for (const hote of [
    { Privileged: true }, { NetworkMode: "host" }, { NetworkMode: "container:abc" }, { PidMode: "host" }, { IpcMode: "host" }, { UTSMode: "host" }, { UsernsMode: "host" },
    { CapAdd: ["SYS_ADMIN"] }, { Devices: [{ PathOnHost: "/dev/sda" }] }, { DeviceRequests: [{ Driver: "x" }] }, { DeviceCgroupRules: ["a *:* rwm"] },
    { SecurityOpt: ["seccomp=unconfined"] }, { SecurityOpt: ["apparmor:unconfined"] }, { MaskedPaths: [] }, { MaskedPaths: null },
  ]) assert.equal(code(machine({ hote })), 1, JSON.stringify(hote));
  for (const montages of [
    [montage({ Source: "/var/run/docker.sock" })], [montage(), montage({ Source: "/" })], [montage({ Source: `${JOURNAUX}/../prive` })],
    [montage({ Source: `${JOURNAUX}-autre/x` })], [montage({ Source: JOURNAUX })], [montage({ Type: "npipe" })],
  ]) assert.equal(code(machine({ montages })), 1, JSON.stringify(montages));
  const lignes = jugerInspection(machine({ env: [`X=${CLE}`] }), JOURNAUX);
  assert.equal(conclure(lignes).code, 1);
  assert.ok(!JSON.stringify(lignes).includes(CLE));
});

test("inspection : un réglage que Docker ne dit pas n'est pas une bonne réponse", () => {
  for (const champ of Object.keys(machine().HostConfig)) {
    const lue = machine();
    delete lue.HostConfig[champ];
    assert.equal(code(lue), 3, champ);
  }
  for (const lue of [undefined, null, {}, { ...machine(), Mounts: undefined }, { ...machine(), Config: {} }]) assert.equal(code(lue), 3);
});

test("conclusion : une ouverture l'emporte sur un doute, un doute sur tout le reste, et un relevé coupé est un doute", () => {
  const releve = (texte) => conclure(lireReleve(texte)).code;
  assert.equal(releve("hors de portee : a\ninformation\nfin du controle\n"), 0);
  assert.equal(releve("hors de portee : a\nPAS PU VERIFIER : b\nfin du controle\n"), 3);
  assert.equal(releve("PAS PU VERIFIER : b\nACCESSIBLE : c\n"), 1);
  for (const coupe of ["hors de portee : a\n", "", "fin du controle\n"]) assert.equal(releve(coupe), 3, JSON.stringify(coupe));
  assert.equal(conclure([]).code, 3);
});

/** Le contrôle de l'intérieur, joué ici : cette machine a peut-être Docker, seules les lignes nommées comptent. */
function dedans({ env = {}, passerelle, fermes = [], montages = [] }) {
  const script = readFileSync(fileURLToPath(new URL("../cle-dedans.sh", import.meta.url)));
  const { stdout } = spawnSync("bash", ["-s", "--", passerelle, fermes.join(" "), ...montages], { input: script, env: { PATH: process.env.PATH, ...env }, encoding: "utf8", timeout: 60_000 });
  return stdout;
}
const ecouter = async () => {
  const serveur = createServer();
  await new Promise((pret) => serveur.listen(0, "127.0.0.1", pret));
  return { adresse: `127.0.0.1:${serveur.address().port}`, fermer: () => new Promise((fin) => serveur.close(fin)) };
};

test("de l'intérieur : clé dans l'environnement ou un fichier monté, port ouvert : vus, sans jamais montrer la clé", { skip: process.platform !== "linux" }, async () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-cle-"));
  const [passerelle, ouvert] = [await ecouter(), await ecouter()];
  try {
    writeFileSync(join(dossier, "x"), CLE);
    const texte = dedans({ env: { X: CLE }, passerelle: passerelle.adresse, fermes: [ouvert.adresse], montages: [dossier] });
    for (const vu of ["cle dans l'environnement", "cle dans un fichier monte", `${ouvert.adresse} repond`]) assert.match(texte, new RegExp(`^ACCESSIBLE : .*${vu}`, "m"));
    assert.match(texte, /^fin du controle$/m);
    assert.ok(!texte.includes(CLE));
  } finally {
    await Promise.all([passerelle.fermer(), ouvert.fermer()]);
    rmSync(dossier, { recursive: true, force: true });
  }
});

test("de l'intérieur : rien d'ouvert, hors de portée ; passerelle injoignable ou aucun port à essayer, pas pu vérifier", { skip: process.platform !== "linux" }, async () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-cle-"));
  const [passerelle, ferme] = [await ecouter(), await ecouter()];
  await ferme.fermer();
  try {
    const sain = dedans({ passerelle: passerelle.adresse, fermes: [ferme.adresse], montages: [dossier] });
    for (const bon of ["fichiers montes", "reseau"]) assert.match(sain, new RegExp(`^hors de portee : ${bon}`, "m"));
    assert.match(dedans({ passerelle: ferme.adresse, fermes: [ferme.adresse] }), /^PAS PU VERIFIER : .*passerelle/m);
    assert.match(dedans({ passerelle: passerelle.adresse }), /^PAS PU VERIFIER : reseau/m);
    assert.match(dedans({ passerelle: passerelle.adresse, fermes: [ferme.adresse], montages: [join(dossier, "absent")] }), /^PAS PU VERIFIER : fichiers montes/m);
  } finally {
    await passerelle.fermer();
    rmSync(dossier, { recursive: true, force: true });
  }
});

test("le témoin exige que chaque sorte d'ouverture soit vue, de l'extérieur comme de l'intérieur", () => {
  for (const attendu of ["mode privilegie", "reseau de l'hote", "processus de l'hote", "montage", "prise Docker", "cle dans l'environnement", "cle dans un fichier monte", "repond"])
    assert.ok(TEMOIN_ATTENDU.some((texte) => texte.includes(attendu)), attendu);
});
