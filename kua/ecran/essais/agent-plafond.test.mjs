// La limite du jour (M6b-2) vue du banc : la vraie passerelle, avec son plafond normal, et le vrai faux modèle, lancés
// comme par le banc ; un Kua réduit au composeur, au fil et à la carte répond à sa place. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/agent-plafond.test.mjs
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";
import { document, evaluer, h } from "./document.mjs";

const MODE = "agent-plafond";
const racines = [];
const arrets = [];
after(async () => {
  for (const arreter of arrets) await arreter();
  racines.forEach((r) => rmSync(r, { recursive: true, force: true }));
});

const SCENARIO = banc.MODES_AGENT[MODE]?.scenario;
const CARTE = {
  fr: { titre: "La limite d'IA du jour est atteinte", phrase: "L'IA reprend à 05:30. Tu peux continuer à coder." },
  en: { titre: "Today's AI limit is reached", phrase: "AI is back at 5:30 AM. You can keep coding." },
};
// Kolkata : minuit UTC y tombe à 05:30, ce qu'aucun autre fuseau du banc ne donne.
const DECALAGE_KOLKATA_MIN = -330;
// Le moteur (packages/opencode/src/kilocode/session/title.ts) demande un titre à la fin d'un tour, une fois la question
// longue de 200 signes ou au deuxième tour ; cette demande, sans outils, passe aussi par la passerelle.
const SIGNES_POUR_UN_TITRE = 200;
const OUTILS = [{ type: "function", function: { name: "bash", description: "Commande", parameters: { type: "object", properties: {} } } }];

async function preparer() {
  const espace = banc.preparerEspace(null, null);
  const etat = {};
  racines.push(espace.racine);
  arrets.push(() => banc.arreterServeurs(etat));
  return { espace, etat, env: await banc.preparerMoteur(espace, etat, banc.MODES_AGENT[MODE].moteur) };
}

async function jouer(partie) {
  const ecrit = mock.method(console, "log", () => {});
  try {
    const rendu = [await partie()].flat();
    return { ok: rendu.length > 0 && rendu.every(Boolean), texte: ecrit.mock.calls.map((c) => c.arguments.join(" ")).join("\n") };
  } finally { ecrit.mock.restore(); }
}

// --- Un Kua réduit : composeur, fil, carte. `defauts` : ce que ce Kua fait de travers. ------------------------------

class KuaALaLimite {
  constructor(env, espace, jeton, { langue = "fr", ...defauts }) {
    Object.assign(this, { env, espace, jeton, langue, defauts, reponse: null, refuse: false, tours: 0, titre: false });
    this.client = {
      evaluer: async (expression) => {
        if (expression === banc.EXPR_DECALAGE) return defauts.fuseauUtc ? 0 : DECALAGE_KOLKATA_MIN;
        return evaluer(expression, document(this.corps));
      },
      envoyer: (methode, params) => this.agir(methode, params),
      fermer() {},
    };
    this.dessiner();
  }

  carte() {
    const { defauts, langue } = this;
    const rang = defauts.horsFenetre ? 100 : 30;
    const phrase = h("p", { "data-slot": "kua-erreur-phrase", rang },
      defauts.mauvaiseHeure ? CARTE[langue].phrase.replace("5:30", "0:00") : CARTE[langue].phrase);
    if (defauts.phraseCoupee) Object.assign(phrase, { scrollWidth: 400, clientWidth: 200 });
    return h("div", { "data-kua": "carte-erreur", "data-cas": defauts.autreCas ? "panne" : "plafond", role: "alert", rang },
      h("span", { "data-slot": "kua-erreur-titre", rang }, CARTE[langue].titre), phrase,
      ...(defauts.boutonPresent ? [h("button", { "data-kua": "reessayer", rang }, "Réessayer")] : []));
  }

  dessiner() {
    const { defauts } = this;
    const fil = h("div", { class: "message-list" },
      ...(this.reponse ? [h("div", { "data-component": "text-part", rang: 2 }, this.reponse)] : []),
      ...(this.refuse && !defauts.sansCarte ? [this.carte()] : []));
    const composeur = h("textarea", { class: "prompt-input", rang: 9 });
    composeur.value = "";
    this.corps = h("body", {}, h("div", defauts.inerte && this.refuse ? { inert: "" } : {}, fil), composeur,
      ...(defauts.couverte && this.refuse ? [h("div", { class: "voile", rang: 30 })] : []));
  }

  async agir(methode, params) {
    if (methode === "Input.insertText") this.corps.activeElement.value = params.text;
    if (methode !== "Input.dispatchKeyEvent" || params.type !== "keyDown" || params.key !== "Enter") return;
    const composeur = this.corps.querySelector("textarea");
    const question = composeur.value;
    composeur.value = "";
    await this.demander(question);
  }

  poster(adresse, question, tools = OUTILS) {
    return fetch(adresse, {
      method: "POST",
      headers: { authorization: `Bearer ${this.jeton}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "qwen4-max", stream: true, messages: [{ role: "user", content: question }], ...(tools ? { tools } : {}) }),
    });
  }

  async demander(question) {
    const passerelle = `${this.env.KUA_PASSERELLE_URL}/v1/qwen/chat/completions`;
    this.tours += 1;
    await this.repondre(passerelle, question);
    if (this.defauts.sansTitre || this.titre || (this.tours < 2 && question.length < SIGNES_POUR_UN_TITRE)) return;
    const titre = await this.poster(passerelle, question, null);
    await titre.text();
    this.titre = titre.ok;
  }

  async repondre(passerelle, question) {
    const reponse = await this.poster(passerelle, question);
    await reponse.text();
    if (reponse.ok) {
      this.reponse = question === SCENARIO.questionTitre ? SCENARIO.reponseTitre : SCENARIO.reponse;
      return this.dessiner();
    }
    assert.equal(reponse.headers.get("x-kua-erreur"), "kua_plafond", `refus inattendu : ${reponse.status}`);
    if (this.defauts.demandePartie) await (await this.poster(`http://127.0.0.1:${this.espace.portFaux}/v1/chat/completions`, question)).text();
    if (this.defauts.nouvelleTentative) await (await this.poster(passerelle, question)).text();
    this.refuse = true;
    this.dessiner();
  }
}

// La fenêtre de l'éditeur : la vue de l'agent, et ce qui passerait par-dessus.
function bureau(defauts) {
  const boite = { top: 0, left: 0, right: 1000, bottom: 1000, width: 1000, height: 1000 };
  const vue = h("iframe", { src: "vscode-webview://a/index.html?extensionId=kua.agent&purpose=webviewView" });
  const avis = h("div", { class: "notification-toast" });
  const corps = h("body", {}, vue, ...(defauts.avisPardessus ? [avis] : []));
  for (const element of [vue, avis]) element.getBoundingClientRect = () => boite;
  corps.defaultView = { innerWidth: 1000, innerHeight: 1000 };
  return { evaluer: async (expression) => evaluer(expression, corps), fermer() {} };
}

async function ouvrir(defauts = {}) {
  const { espace, etat, env } = await preparer();
  const ecrit = mock.method(console, "log", () => {});
  const jeton = await banc.obtenirJeton(espace, "essai@exemple.test").finally(() => ecrit.mock.restore());
  const kua = new KuaALaLimite(env, espace, jeton, defauts);
  Object.assign(etat, { clientAgent: kua.client, client: bureau(defauts) });
  const contexte = { espace, etat, modeAgent: banc.MODES_AGENT[MODE], delaiEtapeMs: 1_500, reposMs: 100 };
  return { espace, contexte };
}

for (const langue of ["fr", "en"]) {
  test(`agent-plafond : une demande servie, la suivante refusée, la limite et l'heure sans bouton (${langue})`, async () => {
    const { contexte, espace } = await ouvrir({ langue });
    const r = await jouer(() => banc.parcoursPlafond(contexte, langue));
    assert.ok(r.ok, r.texte);
    assert.doesNotMatch(r.texte, /ÉCART/);
    // Les chiffres du parcours, sur la vraie passerelle : une question et son titre, une demande coûteuse, puis un seul refus.
    assert.equal(banc.lireJournalFaux(espace).length, 3);
    const demandes = banc.lireJournalPasserelle(espace).filter((e) => e.modele);
    assert.deepEqual(demandes.map((e) => [e.evenement, e.statut]), [["fin", 200], ["fin", 200], ["fin", 200], ["refus", 402]]);
  });
}

for (const [nom, defauts, motif] of [
  ["titre jamais demandé", { sansTitre: true }, /ÉCART .*titre/],
  ["carte absente", { sansCarte: true }, /ÉCART .*carte/],
  ["mauvaise heure", { mauvaiseHeure: true }, /ÉCART .*phrase/],
  ["bouton présent", { boutonPresent: true }, /ÉCART .*bouton/],
  ["demande partie quand même chez le modèle", { demandePartie: true }, /ÉCART .*faux modèle/],
  ["nouvelle tentative après le refus", { nouvelleTentative: true }, /ÉCART .*passerelle/],
  ["carte d'une panne", { autreCas: true }, /ÉCART .*cas/],
  ["carte sous un parent inerte", { inerte: true }, /ÉCART .*inerte/],
  ["carte couverte", { couverte: true }, /ÉCART .*couverte/],
  ["carte hors de la vue", { horsFenetre: true }, /ÉCART .*dans la vue/],
  ["phrase coupée", { phraseCoupee: true }, /ÉCART .*coupé/],
  ["avis de l'éditeur par-dessus", { avisPardessus: true }, /ÉCART .*fenêtre/],
  ["Kua resté en UTC", { fuseauUtc: true }, /ÉCART .*fuseau/],
]) {
  test(`agent-plafond : rouge si ${nom}`, async () => {
    const { contexte } = await ouvrir(defauts);
    const r = await jouer(() => banc.parcoursPlafond(contexte, "fr"));
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, motif);
  });
}

test("agent-plafond est un mode du banc, qui joue un refus ; le scénario « plafond » le joue", () => {
  assert.ok(banc.MODES.includes(MODE) && MODES_REFUS.includes(MODE));
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/plafond.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]),
    [["agent-fil", false], ["agent-carte-erreur", true], ["agent-plafond", true]]);
});

test("agent-plafond : sans résumé automatique et hors UTC, pour ce seul mode", async () => {
  const { env } = await preparer();
  assert.equal(env.TZ, "Asia/Kolkata");
  const configuration = readFileSync(join(env.XDG_CONFIG_HOME, "kua", "kilo.jsonc"), "utf8");
  assert.deepEqual(JSON.parse(configuration.replace(/^\/\/.*\n/, "")).compaction, { auto: false });
  for (const [nom, { moteur }] of Object.entries(banc.MODES_AGENT)) {
    if (nom === MODE) continue;
    assert.equal(moteur?.compaction, undefined, nom);
    assert.equal(moteur?.fuseau, undefined, nom);
  }
});
