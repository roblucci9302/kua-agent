// Le registre des dossiers ouverts abîmé entre deux ouvertures de Kua, vu du banc (agent-registre-abime) : le jugement, ses
// cas rouges, et le parcours avec un faux Kua. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/registre-abime.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { abimer, COMMANDE, EXEMPLAIRES, installerRegistreAbime, LIGNE, lireExemplaires, MODE, QUESTIONS, REGISTRES, REPONSES, TRACE } from "../registre-abime.mjs";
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
function noter(espace, notes) {
  const nom = `${createHash("sha256").update(espace.dossier).digest("hex")}.json`;
  for (const exemplaire of notes) {
    const dossier = join(espace.racine, "xdg", exemplaire, "kua", REGISTRES[0]);
    mkdirSync(dossier, { recursive: true });
    writeFileSync(join(dossier, nom), JSON.stringify({ ecrit: espace.dossier, reel: espace.dossier }));
  }
}

const bon = { rang: 2, envoi: banc.ENVOYEE, carte: false, reponse: true, refus: [], trace: LIGNE.repeat(2), exemplaires: ["lisible", "lisible"] };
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

test("registre abîmé : la question, la commande et les réponses sont celles du faux modèle", () => {
  const modele = readFileSync(new URL("../../observer/faux_modele.py", import.meta.url), "utf8");
  assert.ok(modele.includes(`COMMANDE_REGISTRE = ${JSON.stringify(COMMANDE)}`));
  assert.equal(new Set(REPONSES).size, QUESTIONS.length);
  for (const [rang, question] of QUESTIONS.entries()) assert.match(question, new RegExp(`^kua-scenario:registre-${rang + 1} `));
});

test("registre abîmé : un mode et son scénario, avec un refus joué par agent-refus", () => {
  assert.ok(banc.MODES.includes(MODE));
  assert.ok(!MODES_REFUS.includes(MODE));
  assert.deepEqual(banc.MODES_AGENT[MODE].moteur, { permission: { edit: "allow", bash: "allow" } });
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/registre-abime.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), [["agent-fil", false], [MODE, false], ["agent-refus", true]]);
});
