// Couture : le programme kua/garde-fuite.mjs, tel que les workflows le lancent (clé sur l'entrée standard, code de sortie).
// La clé d'essai est tirée au hasard : aucune clé, même fausse, n'est écrite dans le dépôt.
// Usage : node --test kua/essais/garde-fuite.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const OUTIL = join(dirname(fileURLToPath(import.meta.url)), "..", "garde-fuite.mjs");
const CLE = `essai-${randomBytes(30).toString("base64url")}`;
const ABSENTE = 0;
const TROUVEE = 1;
const PAS_VERIFIE = 2;

function controler(poser, { cle = CLE, sous = "" } = {}) {
  const racine = mkdtempSync(join(tmpdir(), "kua-garde-"));
  try {
    const dossier = join(racine, "resultats");
    mkdirSync(dossier);
    writeFileSync(join(dossier, "journal.txt"), "rien à cacher\n");
    poser(dossier, racine);
    const { status, stdout, stderr } = spawnSync(process.execPath, [OUTIL, join(dossier, sous)], { input: cle, encoding: "utf8" });
    assert.ok(!`${stdout}${stderr}`.includes(CLE), "la clé est affichée");
    return status;
  } finally {
    spawnSync("chmod", ["-R", "u+rwx", racine]);
    rmSync(racine, { recursive: true, force: true });
  }
}
const ecrire = (contenu, nom = "sous/fichier.bin") => (dossier) => {
  mkdirSync(join(dossier, dirname(nom)), { recursive: true });
  writeFileSync(join(dossier, nom), contenu);
};

test("garde-fou de fuite : une clé de la forme d'OpenRouter est trouvée telle quelle, coupée ou en base64", () => {
  const cle = `${"sk-"}or-v1-${randomBytes(32).toString("hex")}`;
  for (const contenu of [`x${cle}y`, `${cle.slice(0, 30)}\n${cle.slice(30)}`, Buffer.from(`Bearer ${cle}`).toString("base64")]) {
    assert.equal(controler(ecrire(contenu), { cle }), TROUVEE);
  }
  assert.equal(controler(ecrire(cle.slice(0, -1)), { cle }), ABSENTE);
});

test("garde-fou de fuite : des résultats sans la clé passent", () => {
  assert.equal(controler(() => {}), ABSENTE);
  assert.equal(controler(ecrire(`autre-${randomBytes(30).toString("base64url")}`)), ABSENTE);
});

for (const [forme, contenu] of [
  ["telle quelle", `{"cle":"${CLE}"}`],
  ["coupée par un retour à la ligne", `${CLE.slice(0, 20)}\n${CLE.slice(20)}`],
  ["coupée par un retour écrit dans du JSON", JSON.stringify(`${CLE.slice(0, 20)}\n${CLE.slice(20)}`)],
  ["en UTF-16", Buffer.from(CLE, "utf16le")],
  ["en base64", Buffer.from(CLE).toString("base64")],
  ["en base64, décalée d'un signe", Buffer.from(`:${CLE}\n`).toString("base64")],
  ["en base64, décalée de deux signes et coupée", Buffer.from(`x:${CLE}\n`).toString("base64").replace(/(.{30})/g, "$1\n")],
  ["en base64url", Buffer.from(`??>${CLE}`).toString("base64url")],
  ["en hexadécimal", Buffer.from(CLE).toString("hex")],
  ["loin dans un gros fichier, à cheval sur deux lectures", Buffer.concat([Buffer.alloc(4 * 1024 * 1024 - 10, 46), Buffer.from(CLE)])],
]) {
  test(`garde-fou de fuite : clé ${forme}, trouvée`, () => assert.equal(controler(ecrire(contenu)), TROUVEE));
}

test("garde-fou de fuite : un lien est suivi, vers un fichier ou un dossier", () => {
  assert.equal(controler((dossier, racine) => { writeFileSync(join(racine, "dehors.txt"), CLE); symlinkSync("../dehors.txt", join(dossier, "lien")); }), TROUVEE);
  assert.equal(controler((dossier, racine) => { mkdirSync(join(racine, "dehors")); writeFileSync(join(racine, "dehors", "a"), CLE); symlinkSync("../dehors", join(dossier, "lien")); }), TROUVEE);
});

test("garde-fou de fuite : la clé dans un nom de fichier ou la cible d'un lien est trouvée", () => {
  assert.equal(controler(ecrire("x", `sous/${CLE}`)), TROUVEE);
  assert.equal(controler((dossier) => symlinkSync(CLE, join(dossier, "lien"))), TROUVEE);
});

test("garde-fou de fuite : une boucle de liens et un lien vers rien n'arrêtent pas le contrôle", () => {
  assert.equal(controler((dossier) => { symlinkSync(".", join(dossier, "boucle")); symlinkSync("nulle-part", join(dossier, "vide")); }), ABSENTE);
});

test("garde-fou de fuite : ce qui n'a pas pu être lu n'est jamais dit absent", () => {
  assert.equal(controler((dossier) => { ecrire("x")(dossier); chmodSync(join(dossier, "sous/fichier.bin"), 0); }), PAS_VERIFIE);
  assert.equal(controler((dossier) => { ecrire("x")(dossier); chmodSync(join(dossier, "sous"), 0); }), PAS_VERIFIE);
});

test("garde-fou de fuite : trouvée ailleurs, elle l'emporte sur un fichier illisible", () => {
  assert.equal(controler((dossier) => { ecrire(CLE, "a.txt")(dossier); ecrire("x", "z/b.txt")(dossier); chmodSync(join(dossier, "z/b.txt"), 0); }), TROUVEE);
});

test("garde-fou de fuite : sans clé, sans dossier ou sans fichier, rien n'est conclu", () => {
  assert.equal(controler(() => {}, { cle: "" }), PAS_VERIFIE);
  assert.equal(controler(() => {}, { cle: "courte" }), PAS_VERIFIE);
  assert.equal(controler(() => {}, { sous: "absent" }), PAS_VERIFIE);
  assert.equal(controler(() => {}, { sous: "journal.txt" }), PAS_VERIFIE);
  assert.equal(controler((dossier) => mkdirSync(join(dossier, "vide")), { sous: "vide" }), PAS_VERIFIE);
});
