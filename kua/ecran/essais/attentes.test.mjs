// Le banc attend le fait, pas une durée : chaque attente a sa limite et dit ce qui manquait.
// Usage : node --test kua/ecran/essais/attentes.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as reglages from "../reglages-agent.mjs";
import { document, evaluer, h } from "./document.mjs";

const ECRAN = join(dirname(fileURLToPath(import.meta.url)), "..");
const racine = mkdtempSync(join(tmpdir(), "essai-attentes-"));
after(() => rmSync(racine, { recursive: true, force: true }));
const duree = async (geste) => { const depart = Date.now(); const rendu = await geste(); return [rendu, Date.now() - depart]; };

// --- Avant une capture ---------------------------------------------------------------------------------------------

// `contenu` : lectures de la vue de l'agent avant qu'elle se dessine ; Infinity : jamais.
function seance({ aLEcran = true, contenu = 0, immobile = true, dejaLue = false } = {}) {
  const vu = { connexions: 0, lectures: 0 };
  const agent = { evaluer: async (expression) => {
    if (expression.includes("getAnimations")) return immobile;
    return ++vu.lectures > contenu ? { ecrans: 1 } : null;
  }, fermer: () => {} };
  const client = { evaluer: async (expression) => (expression.includes("auxiliarybar") ? aLEcran : immobile) };
  const etat = { client, clientAgent: dejaLue ? agent : null };
  const connecterAgent = async () => { vu.connexions++; return agent; };
  return { etat, vu, attendre: (delaiMs = 5_000) => banc.attendreAvantCapture(etat, 1, { delaiMs, agent: true, connecterAgent }) };
}

test("capture : la vue de l'agent à l'écran est attendue jusqu'à ce qu'elle soit dessinée", async () => {
  const s = seance({ contenu: 2 });
  assert.equal(await s.attendre(), null);
  assert.equal(s.vu.connexions, 1);
  assert.equal(s.vu.lectures, 3);
});
test("capture : sans la vue de l'agent à l'écran, rien n'est attendu d'elle", async () => {
  const s = seance({ aLEcran: false });
  const [manque, ms] = await duree(() => s.attendre());
  assert.equal(manque, null);
  assert.equal(s.vu.connexions, 0);
  assert.ok(ms < 2_000, `${ms} ms`);
});
test("capture : une vue déjà lue par le parcours n'est pas rouverte", async () => {
  const s = seance({ dejaLue: true });
  assert.equal(await s.attendre(), null);
  assert.equal(s.vu.connexions, 0);
});
test("capture : une vue qui ne se dessine pas est dite", async () => {
  assert.match(await seance({ contenu: Infinity }).attendre(700), /vue de l'agent/);
});
test("capture : un écran qui bouge encore au bout du délai est dit", async () => {
  assert.match(await seance({ immobile: false }).attendre(700), /bouge/);
});
test("capture : « immobile » attend les polices et les animations qui finissent, pas celles qui tournent sans fin", () => {
  const animation = (iterations) => ({ playState: "running", effect: { getComputedTiming: () => ({ iterations }) } });
  const juger = (status, animations) => evaluer(banc.EXPR_IMMOBILE, { fonts: { status }, getAnimations: () => animations });
  assert.equal(juger("loaded", [animation(Infinity)]), true);
  assert.equal(juger("loaded", [animation(1)]), false);
  assert.equal(juger("loading", []), false);
});

// --- La console de la vue ------------------------------------------------------------------------------------------

test("console : les messages déjà écrits arrivent à l'activation, sans pause après", async () => {
  const gestes = [];
  const connecter = async () => ({ envoyer: async (m) => { gestes.push(m); }, evaluer: async () => { gestes.push("lu"); return 1; }, fermer: () => gestes.push("fermé") });
  const [, ms] = await duree(() => banc.releverConsole("ws://x", () => {}, connecter));
  assert.deepEqual(gestes, ["Runtime.enable", "Log.enable", "lu", "fermé"]);
  assert.ok(ms < 1_500, `${ms} ms`);
});

// --- Le témoin du script -------------------------------------------------------------------------------------------

test("script : le témoin est attendu, même écrit tard et en deux fois", async () => {
  const fichier = join(racine, "temoin");
  setTimeout(() => writeFileSync(fichier, "zero="), 200);
  setTimeout(() => writeFileSync(fichier, "zero=entier\n"), 700);
  assert.equal(await banc.attendreTemoin(fichier, "zero=entier\n", 5_000), true);
});
test("script : un témoin qui ne vient pas est dit absent au bout de la limite", async () => {
  assert.equal(await banc.attendreTemoin(join(racine, "jamais"), "x", 700), false);
});

// --- Réglages : après « Enregistrer » ------------------------------------------------------------------------------

test("réglages : « Enregistrer » a répondu quand la barre part ou qu'une erreur paraît", () => {
  const repondu = (...enfants) => evaluer(reglages.exprEnregistrementRepondu("document.getElementById('active-frame')?.contentDocument", ""),
    document(h("body", {}, ...enfants)));
  const barre = h("div", { class: "settings-save-bar" });
  assert.equal(repondu(barre), false);
  assert.equal(repondu(h("div", { class: "settings-save-bar" }), h("div", { class: "settings-save-bar-error" })), true);
  assert.equal(repondu(), true);
});

// --- Le calme avant une mesure de démarrage ------------------------------------------------------------------------

// Faux `ps` : occupé `occupes` fois, puis calme.
function calme(occupes, { panne = false, max = "10" } = {}) {
  const dossier = mkdtempSync(join(racine, "ps-"));
  writeFileSync(join(dossier, "ps"), `#!/usr/bin/env bash
${panne ? "exit 1" : ""}
n=$(( $( cat "${dossier}/n" 2>/dev/null || echo 0 ) + 1 )); echo "$n" > "${dossier}/n"
if (( n <= ${occupes} )); then echo " 90.0 /System/Library/Frameworks/x y/Support/mds_stores"; fi
echo " 80.0 /usr/local/bin/node"; echo "  1.0 /usr/libexec/mdworker_shared"
`, { mode: 0o755 });
  const r = spawnSync("bash", [join(ECRAN, "attendre-calme.sh")], {
    encoding: "utf8", timeout: 60_000,
    env: { ...process.env, PATH: `${dossier}${delimiter}${process.env.PATH}`, KUA_CALME_SONDAGE_S: "0", KUA_CALME_SONDAGES_MAX: max },
  });
  let lectures = 0;
  try { lectures = Number(readFileSync(join(dossier, "n"), "utf8")); } catch { /* jamais lu */ }
  return { code: r.status, texte: r.stdout + r.stderr, lectures };
}

test("calme : attendu jusqu'à trois lectures calmes de suite", () => {
  const r = calme(2);
  assert.equal(r.code, 0, r.texte);
  assert.equal(r.lectures, 5);
});
test("calme : jamais venu, le programme occupé est nommé", () => {
  const r = calme(1000, { max: "4" });
  assert.equal(r.code, 3, r.texte);
  assert.match(r.texte, /mds_stores/);
});
test("calme : un relevé impossible n'est pas un calme", () => {
  const r = calme(0, { panne: true });
  assert.equal(r.code, 3, r.texte);
});
test("calme : la mesure de démarrage l'attend, sans pause fixe", () => {
  const workflow = readFileSync(join(ECRAN, "..", "..", ".github", "workflows", "kua-mesure-moteur.yml"), "utf8");
  assert.match(workflow, /bash kua\/ecran\/attendre-calme\.sh/);
  assert.doesNotMatch(workflow, /sleep 30\b/);
});
