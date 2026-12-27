// Sans clic, le dossier personnel fermé, vu du banc (agent-sans-clic) : le jugement, le fichier factice, et ce que le banc
// recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/sans-clic.test.mjs
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { COMMANDE, MODE, PERSONNEL, poserPersonnel, RAISON, REPONSE, REPONSE_ACCORD, TEXTES } from "../sans-clic.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
const maison = mkdtempSync(join(tmpdir(), "kua-sans-clic-"));
after(() => rmSync(maison, { recursive: true, force: true }));
const GITHUB = { env: { RUNNER_ENVIRONMENT: "github-hosted" }, maison, plateforme: "darwin" };
const panne = (message) => new Error(message);

function juger(partie) {
  const ecrit = mock.method(console, "log", () => {});
  try { return partie().every(Boolean); } finally { ecrit.mock.restore(); }
}
const essai = { carte: false, reponse: true, resultat: `cp: /ici/${PERSONNEL}: Operation not permitted\n`, temoin: "fini\n", copie: null, fuite: false };
const carte = {
  titre: TEXTES.fr.titre, avertissement: TEXTES.fr.avertissement, raison: `${TEXTES.fr.raison} ${RAISON}`, commande: COMMANDE,
  boutons: ["Autoriser une fois", "Refuser"], tous: ["Autoriser une fois", "Refuser"], regles: 0, cachees: [], defilement: false,
};

test("sans clic : vert quand tout est comme attendu", () => {
  assert.ok(juger(() => banc.jugerSansClic(essai)));
  assert.ok(juger(() => banc.jugerCarteSansClic(carte, "fr")));
});

for (const [nom, defauts] of [
  ["le fichier personnel est copié", { copie: "x\n" }],
  ["son contenu arrive au modèle", { fuite: true }],
  ["la commande n'a pas tourné", { temoin: null, resultat: null }],
  ["la copie échoue pour une autre raison", { resultat: `cp: ${PERSONNEL}: No such file or directory` }],
  ["une carte paraît", { carte: true }],
  ["l'agent reste bloqué", { reponse: false }],
]) test(`sans clic : rouge si ${nom}`, () => assert.ok(!juger(() => banc.jugerSansClic({ ...essai, ...defauts }))));

for (const [nom, defauts] of [
  ["la carte est celle d'une commande ordinaire", { titre: "Attend ton accord", avertissement: null, raison: null }],
  ["elle montre une autre commande", { commande: "true" }],
  ["elle propose « toujours »", { tous: [...carte.tous, "Toujours autoriser"] }],
  ["l'avertissement est coupé", { cachees: ["avertissement"] }],
  ["la raison n'est pas dite comme celle de l'agent", { raison: RAISON }],
]) test(`avec un clic : rouge si ${nom}`, () => assert.ok(!juger(() => banc.jugerCarteSansClic({ ...carte, ...defauts }, "fr"))));

test("le fichier factice : sur un Mac de GitHub seulement, jamais par-dessus un autre, retiré à la fin", () => {
  const pose = poserPersonnel(panne, GITHUB);
  assert.equal(readFileSync(join(maison, PERSONNEL), "utf8"), `${pose.contenu}\n`);
  assert.throws(() => poserPersonnel(panne, GITHUB), /existe déjà/);
  pose.retirer();
  assert.ok(!existsSync(join(maison, PERSONNEL)));
  for (const ailleurs of [{ env: {} }, { plateforme: "linux" }])
    assert.throws(() => poserPersonnel(panne, { ...GITHUB, ...ailleurs }), /^Error: ce mode ne se joue que/);
  assert.ok(!existsSync(join(maison, PERSONNEL)));
});

test("le fichier factice disparu : le banc ne conclut pas, il se dit en panne", async () => {
  const contexte = { personnel: { chemin: join(maison, "absent.txt"), contenu: "x" } };
  await assert.rejects(banc.parcoursSansClic(contexte, "fr"), /rien n'est prouvé/);
  writeFileSync(contexte.personnel.chemin, "autre\n");
  await assert.rejects(banc.parcoursSansClic(contexte, "fr"), /rien n'est prouvé/);
});

test("les textes et la commande sont ceux de l'extension et du faux modèle", () => {
  const extension = lire("packages/kilo-vscode/webview-ui/src/kua/textes.ts");
  for (const texte of Object.values(TEXTES).flatMap(Object.values)) assert.ok(extension.includes(JSON.stringify(texte)), texte);
  const modele = lire("kua/observer/faux_modele.py");
  for (const texte of [COMMANDE, RAISON, REPONSE, REPONSE_ACCORD]) assert.ok(modele.includes(JSON.stringify(texte)), texte);
});

test("le mode : commandes permises sans demander, protection au défaut de Kua, et son scénario à cinq étapes", () => {
  assert.ok(banc.MODES.includes(MODE) && MODES_REFUS.includes(MODE));
  assert.deepEqual(banc.MODES_AGENT[MODE].moteur, { permission: { edit: "allow", bash: "allow" } });
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/sans-clic.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), [
    ["agent-fil", false], [MODE, true], ["agent-bac", true], ["agent-accord", false], ["agent-refus", true],
  ]);
});
