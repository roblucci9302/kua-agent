// Le banc attend le fait, pas une durée : chaque attente a sa limite et dit ce qui manquait.
// Usage : node --test kua/ecran/essais/attentes.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import * as reglages from "../reglages-agent.mjs";
import { document, evaluer, h } from "./document.mjs";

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
test("capture : ce qui bouge est nommé, dix au plus, sans ce qui tourne sans fin", () => {
  const animation = (nom, classe, iterations = 1) => ({ animationName: nom, playState: "running",
    effect: { target: { tagName: "DIV", className: classe }, getComputedTiming: () => ({ iterations }) } });
  const nommer = (status, animations) => evaluer(banc.EXPR_CE_QUI_BOUGE, { fonts: { status }, getAnimations: () => animations });
  assert.equal(nommer("loaded", [animation("paraitre", "carte neuve"), animation("tourne", "rond", Infinity)]), "paraitre sur div.carte.neuve");
  assert.equal(nommer("loading", []), "polices");
  assert.equal(nommer("loaded", Array.from({ length: 30 }, (_, i) => animation(`a${i}`, "x"))).split(", ").length, 10);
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

// --- Avant une capture : la réponse finie --------------------------------------------------------------------------

// `signes` : lectures où le signe « en cours » (« Rédaction de la réponse… ») est encore là ; Infinity : toujours.
function reponse(signes, options = { finie: true }) {
  const vu = { lectures: 0 };
  const agent = { evaluer: async (expression) => (expression.includes("working-indicator") ? (++vu.lectures > signes ? 0 : 1) : true), fermer: () => {} };
  const etat = { client: { evaluer: async () => true }, clientAgent: agent };
  return { vu, attendre: (delaiMs = 5_000) => banc.attendreAvantCapture(etat, 1, { delaiMs, agent: true, ...options }) };
}

test("capture : le signe « en cours » est attendu jusqu'à sa disparition", async () => {
  const s = reponse(2);
  assert.equal(await s.attendre(), null);
  assert.equal(s.vu.lectures, 3);
});
test("capture : un signe « en cours » qui reste au bout du délai est dit", async () => {
  assert.match(await reponse(Infinity).attendre(700), /réponse est encore en cours/);
});
test("capture : un mode qui ne le demande pas est photographié avec son signe", async () => {
  const s = reponse(Infinity, {});
  assert.equal(await s.attendre(), null);
  assert.equal(s.vu.lectures, 0);
});
test("capture : agent-fil demande la réponse finie, et la fin de séance le transmet", async () => {
  assert.equal(banc.MODES_AGENT["agent-fil"].reponseFinie, true);
  let recu;
  await banc.conclureSeance({ client: {} }, { capture: "x.png" }, [true],
    { agent: true, finie: true, attendreImage: async (_etat, _port, options) => { recu = options; return null; }, prendre: async () => {} });
  assert.deepEqual(recu, { agent: true, finie: true });
});
