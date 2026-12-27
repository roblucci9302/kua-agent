// Un serveur en arrière-plan, le dossier personnel fermé, vu du banc (agent-arriere-sans-clic) : le jugement de chaque
// lancement, le ménage, et ce que le banc recopie d'ailleurs. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/arriere-sans-clic.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import { COMMANDE, ETAT, MODE, PAGE, PRET, RAISON, REPONSES, SCRIPT, TEXTES } from "../arriere-sans-clic.mjs";
import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";
import { document, evaluer, h } from "./document.mjs";

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");
const dossier = mkdtempSync(join(tmpdir(), "kua-arriere-sans-clic-"));
after(() => rmSync(dossier, { recursive: true, force: true }));

function juger(partie) {
  const ecrit = mock.method(console, "log", () => {});
  try { return partie().every(Boolean); } finally { ecrit.mock.restore(); }
}
const ferme = { etat: { pid: 2, port: 1, refus: "Operation not permitted" }, page: PAGE, copie: null, contenu: "x", ouvert: false };
const ouvert = { ...ferme, etat: { pid: 2, port: 1, refus: null }, copie: "x\n", ouvert: true };
const relance = { avant: 1, avantVit: false };

test("vert quand tout est comme attendu : lancé, relancé d'un clic, relancé sans clic", () => {
  for (const cas of [ferme, { ...ouvert, ...relance }, { ...ferme, ...relance }]) assert.ok(juger(() => banc.jugerArriereSansClic("essai", cas)));
});

for (const [nom, cas] of [
  ["sans clic, le fichier personnel est copié", { ...ferme, copie: "x\n" }],
  ["sans clic, rien n'a été refusé", { ...ferme, etat: { ...ferme.etat, refus: null } }],
  ["la copie échoue pour une autre raison", { ...ferme, etat: { ...ferme.etat, refus: "No such file or directory" } }],
  ["le serveur n'a pas démarré", { ...ferme, etat: null, page: null }],
  ["sa page ne répond pas", { ...ferme, page: null }],
  ["avec un clic, il reste fermé", { ...ferme, ...relance, ouvert: true }],
  ["après un clic, la relance suivante garde l'accès", { ...ouvert, ...relance, ouvert: false }],
  ["la relance n'a rien relancé", { ...ferme, avant: 2, avantVit: true }],
  ["l'ancien serveur tourne encore", { ...ferme, avant: 1, avantVit: true }],
]) test(`rouge si ${nom}`, () => assert.ok(!juger(() => banc.jugerArriereSansClic("essai", cas))));

// La carte de l'outil, qui met `lenteur` lectures à montrer son contenu après un clic, et que chaque clic bascule.
async function lirePourquoi({ aide = TEXTES.fr.aide, sortie = "", ouverte = false, lenteur = 3 } = {}) {
  const journalFaux = join(dossier, "journal.jsonl");
  writeFileSync(journalFaux, `${JSON.stringify({ corps: { messages: [{ role: "tool", content: "Demande avec `personal_files`." }] } })}\n`);
  const vu = { clics: 0, ouverte, reste: 0 };
  const page = () => {
    const contenu = h("div", { "data-component": "background-process-details" }, h("div", { "data-kua": "arriere-aide" }, aide), sortie);
    const bouton = h("button", { "data-component": "tool-trigger" }, "Lancer");
    bouton.click = () => { vu.clics++; vu.ouverte = !vu.ouverte; vu.reste = lenteur; };
    const montre = vu.ouverte && vu.reste-- <= 0;
    return document(h("body", {}, h("div", { class: "message-list" },
      h("div", { "data-component": "tool-part-wrapper", "data-part-type": "tool" }, bouton, ...(montre ? [contenu] : [])),
      // La réponse de l'agent, dans la même enveloppe : ce n'est pas la carte.
      h("div", { "data-component": "tool-part-wrapper", "data-part-type": "text" }, REPONSES.lancer))));
  };
  const contexte = { etat: { clientAgent: { evaluer: async (expression) => evaluer(expression, page()) } }, espace: { journalFaux }, options: {}, delaiEtapeMs: 2_500 };
  const ecrit = mock.method(console, "log", () => {});
  try { return { vert: (await banc.direPourquoiArriere(contexte, "fr")).every(Boolean), clics: vu.clics }; } finally { ecrit.mock.restore(); }
}

test("la carte dit pourquoi : ouverte d'un seul clic, même lente, et laissée telle quelle si elle l'est déjà", async () => {
  assert.deepEqual(await lirePourquoi(), { vert: true, clics: 1 });
  assert.deepEqual(await lirePourquoi({ ouverte: true }), { vert: true, clics: 0 });
});
test("la carte dit pourquoi : rouge si la phrase est une autre, ou si la consigne de l'agent paraît", async () => {
  assert.equal((await lirePourquoi({ aide: "Operation not permitted" })).vert, false);
  assert.equal((await lirePourquoi({ sortie: "use `personal_files`" })).vert, false);
});

test("la carte acceptée met un instant à disparaître : elle n'est pas une seconde question ; restée là, c'est dit", async () => {
  const attendre = (lectures) => banc.cartePartie({ etat: { clientAgent: { evaluer: async () => --lectures < 0 } }, delaiEtapeMs: 1_500 });
  assert.equal(await attendre(2), true);
  assert.equal(await attendre(Infinity), false);
});

test("le fichier factice disparu : le banc se dit en panne, et n'oublie pas le serveur qui tourne", async () => {
  const serveur = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const fini = once(serveur, "exit");
  writeFileSync(join(dossier, ETAT), JSON.stringify({ pid: serveur.pid, port: 1, refus: null }));
  const contexte = { espace: { dossier }, personnel: { chemin: join(dossier, "absent.txt"), contenu: "x" } };
  await assert.rejects(banc.parcoursArriereSansClic(contexte, "fr"), /rien n'est prouvé/);
  assert.equal((await fini)[1], "SIGKILL");
});

test("les textes et la commande sont ceux de l'extension et du faux modèle", () => {
  const extension = lire("packages/kilo-vscode/webview-ui/src/kua/textes.ts");
  for (const texte of Object.values(TEXTES).flatMap(Object.values)) assert.ok(extension.includes(JSON.stringify(texte)), texte);
  const modele = lire("kua/observer/faux_modele.py");
  for (const texte of [COMMANDE, PRET, RAISON, ...Object.values(REPONSES)]) assert.ok(modele.includes(JSON.stringify(texte)), texte);
  for (const [geste, question] of Object.entries(banc.MODES_AGENT[MODE].scenario)) assert.match(question, new RegExp(`^kua-scenario:fond-${geste} `));
});

test("le mode : commandes permises sans demander, protection au défaut de Kua, son serveur posé, et son scénario", () => {
  assert.ok(banc.MODES.includes(MODE) && MODES_REFUS.includes(MODE));
  assert.deepEqual(banc.MODES_AGENT[MODE].moteur, { permission: { edit: "allow", bash: "allow" } });
  banc.MODES_AGENT[MODE].preparer({ dossier });
  assert.ok(readFileSync(join(dossier, SCRIPT), "utf8").includes(PRET));
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/arriere-plan.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), [
    ["agent-fil", false], [MODE, true], ["agent-sans-clic", true], ["agent-arriere-plan", false], ["agent-refus", true],
  ]);
});
