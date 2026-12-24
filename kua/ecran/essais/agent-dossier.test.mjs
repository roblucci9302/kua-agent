// Le dossier non approuvé (M6c) vu du banc : le vrai faux modèle et la vraie passerelle, lancés comme par le banc ; un
// Kua réduit à la barre d'état, à la vue d'explication, à la question d'approbation et au chat répond à sa place.
// Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/agent-dossier.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";
import { document, evaluer, h } from "./document.mjs";

const MODE = "agent-dossier";
const racines = [];
const arrets = [];
after(async () => {
  for (const arreter of arrets) await arreter();
  racines.forEach((r) => rmSync(r, { recursive: true, force: true }));
});

const TEXTES = {
  fr: { phrase: "Kua ne travaille pas dans ce dossier tant que tu ne l'as pas approuvé. L'agent peut y lire des fichiers et y lancer des commandes.", bouton: "Approuver ce dossier",
    question: "Approuver ce dossier ?", accepter: "Approuver", refuser: "Annuler" },
  en: { phrase: "Kua doesn't work in this folder until you trust it. The agent can read files and run commands in it.", bouton: "Trust this folder",
    question: "Trust this folder?", accepter: "Trust", refuser: "Cancel" },
};
const QUESTION = "Do you trust the authors of the files in this folder?";
const APPLICATION = "/tmp/Kua.app/Contents/MacOS/Kua --user-data-dir x";
const MOTEUR = "/tmp/Kua.app/Contents/Resources/app/extensions/kua.agent/bin/kua serve --port 0";

async function jouer(partie) {
  const ecrit = mock.method(console, "log", () => {});
  try {
    const rendu = [await partie()].flat();
    return { ok: rendu.length > 0 && rendu.every(Boolean), texte: ecrit.mock.calls.map((c) => c.arguments.join(" ")).join("\n") };
  } finally { ecrit.mock.restore(); }
}

const GRANDE = { top: 0, left: 0, right: 1000, bottom: 1000, width: 1000, height: 1000 };
const grand = (element) => Object.assign(element, { getBoundingClientRect: () => GRANDE });

// --- Un Kua réduit. `defauts` : ce qu'il fait de travers. --------------------------------------------------------------

class KuaNonApprouve {
  constructor(espace, env, { langue = "fr", ...defauts }) {
    Object.assign(this, { espace, env, langue, defauts, etat: "restreint", connecte: false, reponse: null });
    this.application = { pid: 100, exitCode: null, signalCode: null };
    this.client = { evaluer: async (expression) => evaluer(expression, this.corps), envoyer: (methode, params) => this.cliquer(methode, params), fermer() {} };
    this.clientAgent = { evaluer: async (expression) => evaluer(expression, document(this.cadre)), envoyer: (methode, params) => this.agir(methode, params), fermer() {} };
    this.dessiner();
    this.dessinerCadre();
  }

  processus() {
    const table = new Map([[this.application.pid, { parent: 1, commande: APPLICATION }]]);
    if (this.defauts.moteurAvant || this.etat === "approuve") table.set(101, { parent: this.application.pid, commande: MOTEUR });
    return table;
  }

  explication() {
    const { defauts, langue } = this;
    const vue = h("div", { class: "welcome-view-content" },
      h("p", { rang: 1 }, defauts.autrePhrase ? "Restricted Mode" : TEXTES[langue].phrase),
      ...(defauts.sansBouton ? [] : [h("div", { class: "button-container" }, h("a", { class: "monaco-button", rang: 3 }, TEXTES[langue].bouton))]));
    if (defauts.coupee) Object.assign(vue, { scrollHeight: 400, clientHeight: 100 });
    return vue;
  }

  dessiner() {
    const { defauts, etat } = this;
    const explique = etat === "restreint" || etat === "confiance" || (etat === "approuve" && defauts.vueRestee);
    const partie = grand(h("div", { class: "part auxiliarybar" }, ...(explique && !defauts.sansVue ? [this.explication()] : [])));
    const morceaux = [partie];
    if (etat === "confiance") {
      const { question, accepter, refuser } = TEXTES[this.langue];
      morceaux.push(h("div", { class: "monaco-dialog-box" }, h("div", { class: "dialog-message-text", rang: 33 }, defauts.autreQuestion ? QUESTION : question),
        h("div", { class: "dialog-message-detail", rang: 36 }, // Comme innerText dans l'éditeur : un retour à la ligne devient <br>.
          ...(defauts.sansDossier ? [] : [this.espace.dossier, h("br"), h("br")]), "L'agent pourra y lire des fichiers."),
        h("div", { class: "dialog-buttons" }, h("a", { class: "monaco-button", rang: 34 }, refuser), h("a", { class: "monaco-button", rang: 35 }, accepter))));
    }
    if (etat !== "approuve" && !defauts.deConfiance) {
      morceaux.push(h("div", { class: "part statusbar" }, h("div", { class: "statusbar-item", rang: 45 }, "Restricted Mode")));
    }
    if (etat === "restreint" && defauts.question) {
      morceaux.push(h("div", { class: "monaco-dialog-box" }, h("div", { class: "dialog-message-text", rang: 30 }, QUESTION),
        h("a", { class: "monaco-button", rang: 31 }, "Yes, I trust the authors"), h("a", { class: "monaco-button", rang: 32 }, "No, I don't trust the authors")));
    }
    if (etat === "approuve" && !defauts.barreVide) {
      const extension = defauts.autreVue ? "autre.extension" : "kua.agent";
      morceaux.push(grand(h("iframe", { src: `vscode-webview://a/index.html?extensionId=${extension}&purpose=webviewView` })));
    }
    if (etat === "restreint" && defauts.couverte) morceaux.push(h("div", { class: "voile", rang: 1 }));
    this.corps = h("body", {}, ...morceaux);
    this.corps.defaultView = { innerWidth: 1000, innerHeight: 1000 };
  }

  dessinerCadre() {
    const fil = h("div", { class: "message-list" }, ...(this.reponse ? [h("p", { rang: 2 }, this.reponse)] : []));
    const composeur = h("textarea", { class: "prompt-input", rang: 9 });
    composeur.value = "";
    this.cadre = h("body", {}, fil, composeur);
  }

  async cliquer(methode, params) {
    if (methode === "Page.captureScreenshot") return { data: Buffer.from("image").toString("base64") };
    if (methode !== "Input.dispatchMouseEvent" || params.type !== "mouseReleased") return;
    const bouton = this.corps.elementFromPoint(params.x, params.y)?.closest(".monaco-button");
    if (!bouton) return;
    const texte = bouton.textContent;
    if (texte === TEXTES[this.langue].bouton) this.etat = "confiance";
    else if (texte === TEXTES[this.langue].accepter) {
      this.etat = "approuve";
      if (this.defauts.relance) this.application = { pid: 200, exitCode: null, signalCode: null };
    }
    this.dessiner();
  }

  async demander(adresse) {
    const reponse = await fetch(adresse, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "qwen4-max", stream: true, messages: [{ role: "user", content: "kua-scenario:texte Bonjour" }] }),
    });
    await reponse.text();
  }

  async agir(methode, params) {
    if (methode === "Input.insertText") this.cadre.activeElement.value = params.text;
    if (methode !== "Input.dispatchKeyEvent" || params.type !== "keyDown" || params.key !== "Enter") return;
    this.cadre.querySelector("textarea").value = "";
    await this.demander(`http://127.0.0.1:${this.espace.portFaux}/v1/chat/completions`);
    if (this.defauts.sansReponse) return;
    this.reponse = banc.MODES_AGENT[MODE].scenario.reponse;
    this.dessinerCadre();
  }
}

async function ouvrir(defauts = {}) {
  const espace = banc.preparerEspace(null, null);
  const etat = {};
  racines.push(espace.racine);
  arrets.push(() => banc.arreterServeurs(etat));
  const env = await banc.preparerMoteur(espace, etat, banc.MODES_AGENT[MODE].moteur);
  const kua = new KuaNonApprouve(espace, env, defauts);
  if (defauts.demandeAvant) await kua.demander(`http://127.0.0.1:${espace.portFaux}/v1/chat/completions`);
  if (defauts.passerelleAvant) await kua.demander(`${env.KUA_PASSERELLE_URL}/v1/qwen/chat/completions`);
  Object.assign(etat, { client: kua.client });
  Object.defineProperty(etat, "processus", { get: () => kua.application });
  const contexte = {
    espace, etat, modeAgent: banc.MODES_AGENT[MODE], delaiEtapeMs: 600, reposMs: 100, options: { capture: join(espace.racine, "etape-2.png") },
    listerProcessus: () => kua.processus(),
    ouvrirVue: async () => {
      etat.clientAgent = kua.clientAgent;
      return { version: defauts.sansConnexion ? "pret" : "connexion", introuvable: false };
    },
    connecter: async () => { kua.connecte = true; },
  };
  return { espace, contexte, kua };
}

for (const langue of ["fr", "en"]) {
  test(`agent-dossier : ouvrir sans approuver, lire, approuver, l'agent répond (${langue})`, async () => {
    const { contexte, espace, kua } = await ouvrir({ langue });
    const r = await jouer(() => banc.parcoursDossier(contexte, langue));
    assert.ok(r.ok, r.texte);
    assert.doesNotMatch(r.texte, /ÉCART/);
    assert.equal(kua.etat, "approuve");
    assert.ok(kua.connecte, "la connexion par le lien n'a pas été jouée");
    assert.equal(banc.lireJournalFaux(espace).length, 1);
    assert.ok(existsSync(join(espace.racine, "etape-2-refus.png")), "image du refus absente");
    assert.ok(existsSync(join(espace.racine, "etape-2-question.png")), "image de la question absente");
  });
}

for (const [nom, defauts, motif] of [
  ["dossier tenu pour sûr", { deConfiance: true }, /ÉCART .*sans approbation/],
  ["question à l'ouverture", { question: true }, /ÉCART .*question/],
  ["vue absente", { sansVue: true }, /ÉCART .*vue d'explication/],
  ["autre phrase dans la vue", { autrePhrase: true }, /ÉCART .*phrase/],
  ["bouton absent", { sansBouton: true }, /ÉCART .*bouton/],
  ["explication coupée", { coupee: true }, /ÉCART .*entière/],
  ["explication couverte", { couverte: true }, /ÉCART .*entière/],
  ["moteur lancé avant l'approbation", { moteurAvant: true }, /ÉCART .*moteur/],
  ["demande au modèle avant l'approbation", { demandeAvant: true }, /ÉCART .*faux modèle/],
  ["demande à la passerelle avant l'approbation", { passerelleAvant: true }, /ÉCART .*passerelle/],
  ["la question d'approbation n'est pas celle de Kua", { autreQuestion: true }, /ÉCART .*question d'approbation/],
  ["la question d'approbation ne nomme pas le dossier", { sansDossier: true }, /ÉCART .*dossier nommé/],
  ["autre vue après l'approbation", { autreVue: true }, /ÉCART .*agent dans la barre/],
  ["barre vide après l'approbation", { barreVide: true }, /ÉCART .*agent dans la barre/],
  ["vue d'avant restée", { vueRestee: true }, /ÉCART .*vue d'avant/],
  ["application relancée", { relance: true }, /ÉCART .*processus/],
  ["pas d'écran de connexion", { sansConnexion: true }, /ÉCART .*connexion/],
  ["pas de réponse", { sansReponse: true }, /ÉCART .*réponse/],
]) {
  test(`agent-dossier : rouge si ${nom}`, async () => {
    const { contexte } = await ouvrir(defauts);
    const r = await jouer(() => banc.parcoursDossier(contexte, "fr"));
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, motif);
  });
}

test("agent-dossier : un écart sur la vue arrête le parcours avant toute approbation", async () => {
  const { contexte, kua } = await ouvrir({ sansVue: true });
  const r = await jouer(() => banc.parcoursDossier(contexte, "fr"));
  assert.equal(kua.etat, "restreint", r.texte);
});

test("agent-dossier est le seul mode qui lance Kua sans couper la confiance de l'éditeur", () => {
  const espace = banc.preparerEspace(null, null);
  racines.push(espace.racine);
  for (const mode of banc.MODES) {
    const args = banc.argumentsKua(espace, 1, true, banc.MODES_AGENT[mode]?.confiance);
    assert.equal(args.includes("--disable-workspace-trust"), mode !== MODE, mode);
  }
  assert.equal(banc.MODES_AGENT[MODE].langue, "fr");
});

test("agent-dossier est un mode du banc, qui joue un refus ; le scénario « dossier » le joue", () => {
  assert.ok(banc.MODES.includes(MODE) && MODES_REFUS.includes(MODE));
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/dossier.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.langue, e.refus ?? false]), [["agent-fil", "fr", false], [MODE, "fr", true]]);
});
