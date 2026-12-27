// Le registre des dossiers ouverts abîmé entre deux ouvertures de Kua, vu du banc (agent-registre-abime) : le jugement, ses
// cas rouges, et le parcours avec un faux Kua. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/registre-abime.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { abimer, COMMANDE, EXEMPLAIRES, installerRegistreAbime, LIGNE, lireExemplaires, MODE, MODE_RACCOURCI, poserRaccourci, QUESTIONS, REGISTRES, REPONSES, TRACE } from "../registre-abime.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const jetables = [];
after(() => { for (const racine of jetables) rmSync(racine, { recursive: true, force: true }); });

/** Un profil où le moteur a noté le dossier d'essai dans ces exemplaires. */
function profil(notes = EXEMPLAIRES) {
  const racine = mkdtempSync(join(tmpdir(), "kua-essai-registre-"));
  jetables.push(racine);
  const espace = { racine, dossier: join(racine, "essai") };
  mkdirSync(espace.dossier);
  noter(espace, notes);
  return espace;
}
function noter(espace, notes, ecrit = espace.dossier) {
  const nom = `${createHash("sha256").update(ecrit).digest("hex")}.json`;
  for (const exemplaire of notes) {
    const dossier = join(espace.racine, "xdg", exemplaire, "kua", REGISTRES[0]);
    mkdirSync(dossier, { recursive: true });
    writeFileSync(join(dossier, nom), JSON.stringify({ ecrit, reel: espace.dossier }));
  }
}

const bon = { rang: 2, tours: 2, envoi: banc.ENVOYEE, carte: false, reponse: true, refus: [], trace: LIGNE.repeat(2), exemplaires: ["lisible", "lisible"] };
function enSilence(agir) {
  const ecrit = mock.method(console, "log", () => {});
  return Promise.resolve(agir()).finally(() => ecrit.mock.restore());
}
const juger = (defauts = {}) => enSilence(() => banc.jugerRegistreAbime("essai", { ...bon, ...defauts }).every(Boolean));

test("registre abîmé : vert quand la commande a tourné et que les deux exemplaires se lisent", async () => assert.ok(await juger()));

for (const [nom, defauts] of [
  ["la commande n'a pas tourné", { trace: LIGNE }],
  ["elle n'a jamais tourné", { trace: null }],
  ["elle a tourné deux fois", { trace: LIGNE.repeat(3) }],
  ["un refus paraît", { refus: ["Unexpected end of JSON input"] }],
  ["le fil est illisible", { refus: null }],
  ["une carte paraît", { carte: true }],
  ["l'agent reste bloqué", { reponse: false }],
  ["la question n'est pas partie", { envoi: "composeur encore plein" }],
  ["un exemplaire reste abîmé", { exemplaires: ["abîmé", "lisible"] }],
  ["le second exemplaire n'existe pas", { exemplaires: ["lisible", "absent"] }],
]) test(`registre abîmé : rouge si ${nom}`, async () => assert.ok(!await juger(defauts)));

test("registre abîmé : chaque fiche d'un exemplaire est abîmée, l'autre reste ; rien à abîmer se dit", () => {
  const espace = profil();
  assert.deepEqual(lireExemplaires(espace), ["lisible", "lisible"]);
  assert.equal(abimer(espace, "state"), 1);
  assert.deepEqual(lireExemplaires(espace), ["abîmé", "lisible"]);
  assert.equal(abimer(espace, "data"), 1);
  assert.deepEqual(lireExemplaires(espace), ["abîmé", "abîmé"]);
  const ancien = profil(["state"]);
  assert.equal(abimer(ancien, "data"), 0);
  assert.deepEqual(lireExemplaires(ancien), ["lisible", "absent"]);
});

/** Un faux Kua : `repare` dit s'il survit à un registre abîmé, `notes` les exemplaires qu'il tient. */
function fauxKua({ repare, notes = EXEMPLAIRES }) {
  const espace = profil([]);
  const vu = { fermetures: 0, ouvert: true };
  const refus = [];
  const outils = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 1, ENVOYEE: banc.ENVOYEE, EXPR_REFUS: "refus",
    ligne: (_nom, _attendu, _obtenu, ok) => !!ok,
    ouvrirVueAgent: async () => ({ pret: true, resultat: true }),
    envoyerQuestion: async () => {
      assert.ok(vu.ouvert, "une question, Kua fermé");
      const abime = lireExemplaires(espace).includes("abîmé");
      if (abime && !repare) refus.push("Unexpected end of JSON input");
      else {
        noter(espace, notes);
        appendFileSync(join(espace.dossier, TRACE), LIGNE);
      }
      return banc.ENVOYEE;
    },
    attendreSansCarte: async () => ({ carte: false, reponse: true }),
    rouvrirKua: async (contexte, entre) => {
      vu.ouvert = false;
      await entre();
      vu.ouvert = true;
      vu.fermetures += 1;
    },
    imageDe: async () => {},
  };
  const { parcours } = installerRegistreAbime(outils);
  const contexte = { espace, etat: { clientAgent: { evaluer: async () => refus } }, options: {} };
  return { vu, jouer: () => parcours(contexte) };
}

test("registre abîmé : trois ouvertures, vert si Kua répare", async () => {
  const kua = fauxKua({ repare: true });
  assert.ok((await kua.jouer()).every(Boolean));
  assert.equal(kua.vu.fermetures, 2);
});
test("registre abîmé : rouge dès la deuxième ouverture si Kua ne répare pas, et le parcours s'arrête là", async () => {
  const kua = fauxKua({ repare: false });
  assert.ok(!(await kua.jouer()).every(Boolean));
  assert.equal(kua.vu.fermetures, 1);
});
test("registre abîmé : rouge si Kua ne tient qu'un exemplaire", async () => {
  assert.ok(!(await fauxKua({ repare: true, notes: ["state"] }).jouer()).every(Boolean));
});

// --- Le projet ouvert par un raccourci -----------------------------------------------------------------------------

const DIT = "Rien n'a été lancé : Kua ne sait plus où menait le dossier /essai/raccourci, qui passe par un raccourci. Ouvre le vrai dossier dans une fenêtre de Kua.";
const refuse = { rang: 2, tours: 1, envoi: banc.ENVOYEE, carte: false, reponse: true, refus: [DIT], trace: LIGNE };
const jugerRefus = (defauts = {}) => enSilence(() => banc.jugerRegistreRefuse("essai", { ...refuse, ...defauts }).every(Boolean));

test("raccourci : vert quand rien ne tourne et que l'écran dit pourquoi et quoi faire", async () => assert.ok(await jugerRefus()));
for (const [nom, defauts] of [
  ["la commande a tourné", { trace: LIGNE.repeat(2) }],
  ["aucun refus ne paraît", { refus: [] }],
  ["le fil est illisible", { refus: null }],
  ["le refus ne dit pas pourquoi", { refus: ["Unexpected end of JSON input"] }],
  ["le refus ne dit pas quoi faire", { refus: [DIT.split(". Ouvre")[0]] }],
  ["une carte paraît", { carte: true }],
  ["la question n'est pas partie", { envoi: "composeur encore plein" }],
]) test(`raccourci : rouge si ${nom}`, async () => assert.ok(!await jugerRefus(defauts)));

/** Un faux Kua ouvert par le raccourci : `refuse`, il refuse un raccourci au registre abîmé ; `relance`, un dossier ouvert lui donne un moteur neuf. */
function fauxKuaRaccourci({ refuse: sait = true, relance = true, note = true, barre = true }) {
  const espace = profil([]);
  poserRaccourci(espace);
  assert.equal(realpathSync(espace.ouvert), realpathSync(espace.dossier));
  const vu = { ici: espace.ouvert, moteurs: [1], bloque: false };
  let refus = [];
  const { parcoursRaccourci } = installerRegistreAbime({
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 1, ENVOYEE: banc.ENVOYEE, EXPR_REFUS: "refus",
    ligne: (_nom, _attendu, _obtenu, ok) => !!ok,
    ouvrirVueAgent: async () => ({ pret: true, resultat: true }),
    envoyerQuestion: async () => {
      if (vu.ici === espace.ouvert && lireExemplaires(espace, espace.ouvert).includes("abîmé") && sait) vu.bloque = true;
      if (vu.bloque) refus.push(DIT);
      else {
        if (note) noter(espace, EXEMPLAIRES, vu.ici);
        appendFileSync(join(espace.dossier, TRACE), LIGNE);
      }
      return banc.ENVOYEE;
    },
    attendreSansCarte: async () => ({ carte: false, reponse: true }),
    rouvrirKua: async (_contexte, entre) => { await entre(); vu.moteurs = [2]; },
    ouvrirDansLaFenetre: async (_contexte, dossier) => {
      const avant = vu.moteurs;
      vu.ici = dossier;
      refus = [];
      if (relance) Object.assign(vu, { moteurs: [3], bloque: false });
      return avant;
    },
    jugerBarreDroite: async () => barre,
    moteursDe: () => vu.moteurs,
    imageDe: async () => {},
  });
  return () => parcoursRaccourci({ espace, etat: { clientAgent: { evaluer: async () => refus } }, options: {} });
}

test("raccourci : vert si le registre abîmé fait refuser, et si le vrai dossier ouvert dans la fenêtre marche", async () => {
  assert.ok((await fauxKuaRaccourci({})()).every(Boolean));
});
for (const [nom, defaut] of [
  ["Kua lance quand même la commande", { refuse: false }],
  ["la fenêtre garde son moteur", { relance: false }],
  ["le panneau de l'agent reste caché dans le dossier ouvert", { barre: false }],
  ["Kua ne note pas le raccourci : rien ne serait prouvé", { note: false }],
]) test(`raccourci : rouge si ${nom}`, async () => assert.ok(!(await fauxKuaRaccourci(defaut)()).every(Boolean)));

test("raccourci : Kua s'ouvre par lui, pas par le vrai dossier", () => {
  const espace = { profil: "/p", extensions: "/x", dossier: "/essai", fichier: "/essai/a.ts" };
  const ouvert = (e) => { const args = banc.argumentsKua(e, 1, false); return args[args.indexOf("--new-window") + 1]; };
  assert.equal(ouvert(espace), "/essai");
  assert.equal(ouvert({ ...espace, ouvert: "/raccourci" }), "/raccourci");
});

test("registre abîmé : la question, la commande et les réponses sont celles du faux modèle", () => {
  const modele = readFileSync(new URL("../../observer/faux_modele.py", import.meta.url), "utf8");
  assert.ok(modele.includes(`COMMANDE_REGISTRE = ${JSON.stringify(COMMANDE)}`));
  assert.equal(new Set(REPONSES).size, QUESTIONS.length);
  for (const [rang, question] of QUESTIONS.entries()) assert.match(question, new RegExp(`^kua-scenario:registre-${rang + 1} `));
});

test("registre abîmé : deux modes et leur scénario, avec un refus joué par agent-refus", () => {
  for (const mode of [MODE, MODE_RACCOURCI]) {
    assert.ok(banc.MODES.includes(mode));
    assert.ok(!MODES_REFUS.includes(mode));
    assert.deepEqual(banc.MODES_AGENT[mode].moteur, { permission: { edit: "allow", bash: "allow" } });
  }
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/registre-abime.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), [["agent-fil", false], [MODE, false], [MODE_RACCOURCI, false], ["agent-refus", true]]);
});
