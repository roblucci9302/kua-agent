// Coutures : ce qu'un lancement a le droit de demander (lancement.mjs), et ce que le faux fournisseur refuse comme le vrai.
// Aucun modèle.
// Usage : node --test kua/vrai-modele/essais/lancement.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { NANODOLLARS, TABLE, aPrixComplet, plafondNecessaire } from "../../passerelle/prix.ts";
import { evenementsDe, refusDe } from "../faux-anthropic.mjs";
import { DONNEES, FAUX, MINUTES_JOB_MAX, TABLE_DU_BANC, choisir, delaiDe, lireTaches, minutesDe, plafondDe } from "../lancement.mjs";
import { TACHES } from "../taches.mjs";

const OUTILS = join(dirname(fileURLToPath(import.meta.url)), "..");
const idDe = (nom) => TABLE.find((modele) => modele.nom === nom).id;

test("modèle : chaque choix vient de la table, avec son plafond ; le faux ne joint jamais un vrai fournisseur", () => {
  const lus = Object.keys(DONNEES.choix).map((nom) => { const { modele, plafondDollars, reel } = choisir(nom); return [nom, modele.nom, plafondDollars, reel]; });
  assert.deepEqual(lus, [
    ["haiku", "Claude Haiku 5.5", 1, true], ["sonnet", "Claude Sonnet 5.6", 3, true], ["opus", "Claude Opus 5.6", 5, true], ["fable", "Claude Fable 5.2", 8, true],
    ["luna", "GPT-6 Luna (OpenRouter)", 1, true], ["gemini", "Gemini 3.8 Flash (OpenRouter)", 2, true], ["deepseek", "DeepSeek V4.1 Flash (OpenRouter)", 1, true],
    ["qwen", "Qwen4 Max (OpenRouter)", 2, true], ["qwen-flash", "Qwen3.8 Flash (OpenRouter)", 1, true], ["glm", "GLM 5.3 (OpenRouter)", 6, true], ["grok", "Grok 4.7 (OpenRouter)", 2.5, true],
    ["codestral", "Codestral (OpenRouter)", 1, true],
    // Une équipe porte le nom du modèle qui dirige ; ses règles sont dans equipe.test.mjs.
    ["sonnet-haiku", "Claude Sonnet 5.6", 2, true],
  ]);
  assert.deepEqual([choisir(FAUX).reel, choisir(FAUX).modele.nom], [false, "Claude Haiku 5.5"]);
  for (const nom of ["reel", "", "constructor", undefined, idDe("Claude Opus 5.6")]) assert.throws(() => choisir(nom), /modèle inconnu.*faux, faux-equipe, haiku, sonnet, opus, fable/);
});

test("table du banc : prix complets, qui ne baissent jamais d'un palier à l'autre, et plafonds qui suffisent sans dépasser le crédit", () => {
  const propres = TABLE_DU_BANC.filter((modele) => !TABLE.includes(modele));
  assert.deepEqual(propres.map(({ id }) => id), Object.values(DONNEES.choix).filter(({ fournisseur }) => fournisseur === "openrouter").map(({ modele }) => modele));
  for (const modele of propres) {
    assert.ok(aPrixComplet(modele), modele.id);
    for (const palier of modele.paliers) assert.ok(palier.cacheEcriture >= palier.entree && palier.cacheLecture <= palier.entree, modele.id);
    for (const [rang, palier] of modele.paliers.slice(1).entries()) {
      for (const prix of ["entree", "cacheLecture", "cacheEcriture", "cacheEcritureLongue", "sortie"]) assert.ok(palier[prix] >= modele.paliers[rang][prix], `${modele.id} ${prix}`);
    }
    // Une demande exige que chacun de ses réglages soit appliqué : la température écarterait des hébergeurs.
    assert.equal(modele.temperature, false, modele.id);
  }
  for (const nom of Object.keys(DONNEES.choix)) {
    const { modele, plafondDollars } = choisir(nom);
    assert.ok(plafondDollars * NANODOLLARS >= plafondNecessaire(modele), nom);
    if (propres.includes(modele)) assert.ok(plafondDollars <= DONNEES.creditMaxDollars, nom);
  }
  assert.equal(DONNEES.creditMaxDollars, 10.7);
});

test("clés : une forme par fournisseur, que le lanceur reconnaît aussi ; toute autre est refusée", () => {
  assert.deepEqual(Object.keys(DONNEES.cles), DONNEES.fournisseursAvecCle);
  const duLanceur = /grep -qE '([^']+)'/.exec(readFileSync(join(OUTILS, "demarrer-passerelle.sh"), "utf8").split('CLE="$( cat )"')[1])[1];
  const acceptee = (cle) => spawnSync("grep", ["-qE", duLanceur], { input: `${cle}\n` }).status === 0;
  const formes = (cle) => DONNEES.fournisseursAvecCle.filter((nom) => new RegExp(DONNEES.cles[nom].forme).test(cle));
  const [A, O] = ["ant-", "or-v1-"].map((suite) => `sk-${suite}`);
  const bonnes = [[`${A}essai-${"a1".repeat(12)}`, "anthropic"], [O + "0f".repeat(32), "openrouter"]];
  for (const [cle, fournisseur] of bonnes) assert.deepEqual([acceptee(cle), formes(cle)], [true, [fournisseur]]);
  for (const cle of ["", "x".repeat(80), `${A}court`, O + "0f".repeat(31), O + "0f".repeat(33), O + "0G".repeat(32), ` ${O}${"0f".repeat(32)}`]) assert.deepEqual([acceptee(cle), formes(cle)], [false, []], cle.length);
});

test("modèle : un fabricant sans clé au banc, un modèle hors de la table ou sans prix, est refusé avec sa raison", () => {
  const autre = TABLE.find(({ fournisseur }) => fournisseur === "openai");
  const avec = (ligne) => ({ ...DONNEES, choix: { essai: { plafondDollars: 1, ...ligne } } });
  assert.throws(() => choisir("essai", avec({ fournisseur: autre.fournisseur, modele: autre.id })), new RegExp(`${autre.nom}.*openai.*pas la clé`));
  assert.throws(() => choisir("essai", avec({ fournisseur: "anthropic", modele: "absent" })), /n'est pas servi/);
  const sansPrix = TABLE.map((modele) => ({ ...modele, paliers: [] }));
  assert.throws(() => choisir("haiku", DONNEES, sansPrix), /n'est pas servi/);
  // Le jour où sa clé est là, une ligne suffit.
  assert.equal(choisir("essai", { ...avec({ fournisseur: autre.fournisseur, modele: autre.id }), fournisseursAvecCle: ["openai"] }).modele, autre);
});

test("plafond : une entrée ne peut que l'abaisser, et jamais sous ce que la sortie du modèle demande", () => {
  assert.equal(plafondDe(choisir("sonnet"), ""), 3);
  assert.equal(plafondDe(choisir("sonnet"), "1.5"), 1.5);
  assert.equal(plafondDe(choisir("fable"), "8"), 8);
  for (const valeur of ["3.01", "30", "0", "-1", "1e1", "1,5", " 1", "x", "0.0000001"]) assert.throws(() => plafondDe(choisir("sonnet"), valeur), /plafond/, valeur);
  // 32 000 jetons de sortie, quatre fois.
  assert.equal(plafondDe(choisir("opus"), "2.56"), 2.56);
  assert.throws(() => plafondDe(choisir("opus"), "2.55"), /2,56 \$ au moins/);
  assert.throws(() => plafondDe(choisir("fable"), "5"), /5,12 \$ au moins/);
});

test("tâches : celles de taches.mjs, chacune une fois, et le contrôle de la clé en plus avec le faux", () => {
  const sans = (absente) => TACHES.filter(({ id }) => id !== absente);
  for (const absente of ["application", "evolution"]) assert.deepEqual(lireTaches(sans(absente).map(({ id }) => id).join(","), true), sans(absente));
  assert.throws(() => lireTaches("evolution,bug,application", true), /deux lancements/);
  assert.deepEqual(lireTaches("bug", false).map(({ id }) => id), ["controle", "bug"]);
  for (const liste of ["", "bug,", "bug,bug", "inconnue", "bug;ls", "controle"]) assert.throws(() => lireTaches(liste, true), /tâches/, liste);
});

test("délais : cinq minutes, ou celui de la tâche ; le workflow suit, sans dépasser ce que le contrôle de la clé regarde", () => {
  assert.deepEqual([delaiDe({}), delaiDe({ delaiMs: 1_200_000 })], [300_000, 1_200_000]);
  for (const delaiMs of [0, -1, "5", 1.5, null]) assert.throws(() => delaiDe({ id: "x", delaiMs }), /délai/);
  const courte = minutesDe([{}]);
  assert.ok(courte.seance > 5 && courte.job > courte.seance);
  assert.equal(minutesDe([{ delaiMs: 1_200_000 }]).seance - courte.seance, 15);
  assert.throws(() => minutesDe(Array(60).fill({})), /trop long/);
  // Le contrôle ne lit que les fichiers des dernières minutes : un job plus long lui cacherait les premiers.
  assert.ok(MINUTES_JOB_MAX < Number(/-mmin -(\d+)/.exec(readFileSync(join(OUTILS, "chercher-cle.sh"), "utf8"))[1]));
});

test("programme : il écrit ce que le workflow lit, ou refuse en disant pourquoi", () => {
  const lancer = (...args) => spawnSync(process.execPath, [join(OUTILS, "lancement.mjs"), ...args], { encoding: "utf8" });
  const bon = lancer("faux", "", "question,bug");
  assert.deepEqual([bon.status, bon.stdout.split("\n").slice(0, 2)], [0, ["plafond=1", "taches=controle,question,bug"]]);
  assert.match(bon.stdout, /^minutes=\d+\nminutes_job=\d+\n$/m);
  for (const [args, raison] of [[["reel", "", "bug"], /modèle inconnu/], [["opus", "50", "bug"], /plafond/], [["opus", "", "x"], /tâches/]]) {
    const refus = lancer(...args);
    assert.deepEqual([refus.status, refus.stdout], [1, ""]);
    assert.match(refus.stderr, raison);
  }
});

test("aucun outil du banc n'écrit le nom d'un modèle : ils le lisent dans les données", () => {
  const noms = [...Object.keys(DONNEES.choix), ...TABLE_DU_BANC.flatMap(({ id, nom }) => [id, nom])];
  const code = (fichier) => readFileSync(join(OUTILS, fichier), "utf8").replace(/^\s*(\/\/|#).*$/gm, "");
  const nommes = (texte) => noms.filter((nom) => new RegExp(`\\b${nom}\\b`, "i").test(texte));
  assert.deepEqual(nommes("const x = 'Claude Haiku 5.5'"), ["haiku", "Claude Haiku 5.5"]);
  for (const fichier of ["lancement.mjs", "passerelle.mjs", "credit.mjs", "jouer.mjs", "juger.mjs", "rapport.mjs", "verifier-equipe.mjs", "consigne-equipe.md", "faux-anthropic.mjs", "taches.mjs", "commun.sh", "demarrer-passerelle.sh", "seance.sh"]) {
    assert.deepEqual(nommes(code(fichier)), [], fichier);
  }
});

// --- Le faux fournisseur dit non comme le vrai -------------------------------------------------

const DEMANDE = { max_tokens: 9, messages: [{ role: "user", content: "x" }] };
const LIAISON = { block_binding: { prefix_mismatch_behavior: "drop_block" } };

test("faux fournisseur : les réglages que la documentation refuse sont refusés, modèle par modèle", () => {
  const [haiku, opus] = ["Claude Haiku 5.5", "Claude Opus 5.6"].map(idDe);
  const refus = (model, reste, betas = "") => refusDe({ ...DEMANDE, model, ...reste }, betas) !== null;
  for (const model of [haiku, opus]) {
    assert.equal(refus(model, { thinking: { type: "adaptive" }, tool_choice: { type: "auto" } }), false);
    assert.equal(refus(model, { thinking: { type: "enabled", budget_tokens: 5 } }), true);
    assert.equal(refus(model, { temperature: 0.5 }), true);
    assert.equal(refus(model, { messages: [...DEMANDE.messages, { role: "assistant", content: "Je" }] }), true);
    assert.equal(refus(model, { thinking: { type: "adaptive", ...LIAISON } }), true);
    assert.equal(refus(model, { thinking: { type: "adaptive", ...LIAISON } }, "thinking-binding-controls-2026-08-01"), false);
  }
  assert.deepEqual([haiku, opus].map((model) => refus(model, { thinking: { type: "disabled" } })), [false, true]);
  assert.deepEqual([haiku, opus].map((model) => refus(model, { tool_choice: { type: "any" } })), [false, true]);
});

test("faux fournisseur : sa réflexion doit revenir telle quelle avec l'outil qu'elle précède", () => {
  const evenements = evenementsDe({ outil: { name: "bash", input: { command: "ls" } } }, idDe("Claude Haiku 5.5"), "7");
  const [reflexion, outil] = evenements.filter(({ type }) => type === "content_block_start").map(({ content_block: bloc }) => bloc);
  const signature = evenements.find(({ delta }) => delta?.type === "signature_delta").delta.signature;
  assert.deepEqual([reflexion.type, outil.type], ["thinking", "tool_use"]);
  const tour = (...contenu) => ({ ...DEMANDE, model: idDe("Claude Haiku 5.5"), messages: [...DEMANDE.messages, { role: "assistant", content: contenu }, { role: "user", content: "suite" }] });
  assert.equal(refusDe(tour({ ...reflexion, signature }, outil), ""), null);
  for (const contenu of [[outil], [{ ...reflexion, signature: "autre" }, outil], [{ ...reflexion, signature, thinking: "ajout" }, outil]]) {
    assert.match(refusDe(tour(...contenu), ""), /réflexion/);
  }
});
