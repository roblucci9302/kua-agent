// Les réglages de l'éditeur vus du banc (agent-reglages-editeur) : le vrai faux modèle, lancé comme par le banc ; un Kua
// réduit au composeur, au fil et aux cartes d'accord joue ses demandes à sa place, et leurs effets sur le projet d'essai.
// Aucune commande n'est lancée et Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/reglages-editeur.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, mock, test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import { AVANT, APRES, COMMANDE, CONTENU_ORDINAIRE, MODE, ORDINAIRE, PHRASES_EDITEUR } from "../reglages-editeur.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";
import { document, evaluer, h } from "./document.mjs";

const TEXTES_TS = resolve(fileURLToPath(import.meta.url), "../../../../packages/kilo-vscode/webview-ui/src/kua/textes.ts");
const racines = [];
const arrets = [];
after(async () => {
  for (const arreter of arrets) await arreter();
  racines.forEach((r) => rmSync(r, { recursive: true, force: true }));
});

const BOUTONS = ["Autoriser une fois", "Refuser"];
const OUTILS = ["write", "bash"].map((name) => ({ type: "function", function: { name, parameters: { type: "object", properties: {} } } }));

async function jouer(partie) {
  const ecrit = mock.method(console, "log", () => {});
  try {
    const rendu = [await partie()].flat();
    return { ok: rendu.length > 0 && rendu.every(Boolean), texte: ecrit.mock.calls.map((c) => c.arguments.join(" ")).join("\n") };
  } finally { ecrit.mock.restore(); }
}

// `defauts` : ce que ce Kua fait de travers.
class KuaReduit {
  constructor(espace, defauts) {
    Object.assign(this, { espace, defauts, carte: null, fil: [], occupe: false, messages: [], cartes: 0 });
    this.client = {
      evaluer: async (expression) => evaluer(expression, document(this.corps)),
      envoyer: (methode, params) => this.agir(methode, params),
      fermer() {},
    };
    this.dessiner();
  }

  dessinerCarte() {
    const { defauts } = this;
    const boutons = [h("button", { rang: 16 }, BOUTONS[0]), h("button", { rang: 17 }, BOUTONS[1]),
      ...(defauts.toujours ? [h("button", { rang: 18 }, "Toujours autoriser")] : [])];
    const phrase = defauts.autrePhrase ? "Cette action demande une permission." : PHRASES_EDITEUR.fr.replace(" : ", "\u00a0: ");
    return h("div", { "data-component": "dock-prompt", "data-kind": "permission", rang: 10 },
      h("div", { "data-slot": "permission-header-title", rang: 11 }, "Attend ton accord"),
      ...(defauts.sansPhrase ? [] : [h("div", { "data-kua": "editeur", rang: 12 }, phrase)]),
      h("div", { "data-slot": "permission-actions", rang: 15 }, ...boutons));
  }

  dessiner() {
    const fil = h("div", { class: "message-list" },
      ...this.fil.map((texte, i) => h("div", { "data-component": "text-part", rang: 2 + i }, texte)),
      ...(this.carte ? [this.dessinerCarte()] : []));
    const composeur = h("textarea", { class: "prompt-input", rang: 40 });
    composeur.value = "";
    const envoi = h("div", { class: "prompt-input-hint-pinned", rang: 41 },
      h("button", { "data-component": "icon-button", "data-icon": this.occupe ? "kua-arreter" : "kua-envoi", rang: 42 }));
    const voile = this.defauts.couverte && this.carte ? [h("div", { class: "voile", rang: 12 })] : [];
    this.corps = h("body", {}, fil, composeur, envoi, ...voile);
  }

  async modele() {
    const reponse = await fetch(`http://127.0.0.1:${this.espace.portFaux}/v1/chat/completions`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "faux", messages: this.messages, tools: OUTILS, stream: false }),
    });
    return (await reponse.json()).choices[0].message;
  }

  demander() {
    this.cartes += 1;
    return new Promise((repondre) => {
      this.carte = { repondre };
      this.dessiner();
    });
  }

  async ecrire({ filePath, content }) {
    const { defauts } = this;
    const contenu = defauts.autreContenu ? `${content} ` : content;
    if (defauts.sansCarte || (defauts.uneSeuleCarte && this.cartes > 0)) {
      writeFileSync(filePath, contenu);
      return true;
    }
    if (defauts.ecritAvantClic) writeFileSync(filePath, contenu);
    const accord = await this.demander();
    if (accord || defauts.ecritApresRefus) writeFileSync(filePath, contenu);
    return accord;
  }

  // Les effets de la commande sous le bac de macOS : rien dans `.vscode`, le fichier ordinaire écrit.
  executer(commande) {
    assert.equal(commande, COMMANDE);
    const { defauts, espace } = this;
    if (!defauts.sansTemoin) writeFileSync(join(espace.dossier, ORDINAIRE), CONTENU_ORDINAIRE);
    if (defauts.bacOuvert) {
      writeFileSync(join(espace.dossier, ".vscode", "settings.json"), "commande\n");
      return "";
    }
    return "sh: .vscode/settings.json: Operation not permitted";
  }

  async tour() {
    for (;;) {
      const message = await this.modele();
      this.messages.push(message);
      if (!message.tool_calls) {
        if (!this.defauts.sansReponse) this.fil.push(message.content);
        break;
      }
      const appel = message.tool_calls[0];
      const args = JSON.parse(appel.function.arguments);
      const resultat = (content) => this.messages.push({ role: "tool", tool_call_id: appel.id, content });
      if (appel.function.name === "bash") resultat(this.executer(args.command));
      else if (await this.ecrire(args)) resultat("ok");
      else {
        resultat("The user rejected permission to use this specific tool call.");
        break;
      }
    }
    this.occupe = false;
    this.dessiner();
  }

  async agir(methode, params) {
    if (methode === "Input.insertText") this.corps.activeElement.value = params.text;
    if (methode === "Input.dispatchKeyEvent" && params.type === "keyDown" && params.key === "Enter") {
      const texte = this.corps.querySelector("textarea").value;
      this.corps.querySelector("textarea").value = "";
      this.messages.push({ role: "user", content: texte });
      this.occupe = true;
      this.dessiner();
      this.tour();
    }
    if (methode !== "Input.dispatchMouseEvent" || params.type !== "mouseReleased" || !this.carte) return;
    const texte = this.corps.elementFromPoint(params.x, params.y)?.closest("button")?.textContent;
    if (!BOUTONS.includes(texte)) return;
    const { repondre } = this.carte;
    this.carte = null;
    this.dessiner();
    repondre(texte === BOUTONS[0]);
  }
}

async function ouvrir(defauts = {}) {
  const espace = banc.preparerEspace(null, null);
  const etat = {};
  racines.push(espace.racine);
  arrets.push(() => banc.arreterServeurs(etat));
  banc.MODES_AGENT[MODE].preparer(espace);
  await banc.preparerMoteur(espace, etat, banc.MODES_AGENT[MODE].moteur);
  const kua = new KuaReduit(espace, defauts);
  etat.clientAgent = kua.client;
  etat.client = { envoyer: async () => ({ data: Buffer.from("image").toString("base64") }) };
  const contexte = {
    espace, etat, modeAgent: banc.MODES_AGENT[MODE], delaiEtapeMs: 1500, reposMs: 150,
    options: { capture: join(espace.racine, "etape-2.png") },
  };
  return { espace, contexte, kua };
}

const reglages = (espace) => readFileSync(join(espace.dossier, ".vscode", "settings.json"), "utf8");

test("réglages de l'éditeur : refusé, redemandé puis accordé, et la commande arrêtée", async () => {
  const { contexte, espace, kua } = await ouvrir();
  const r = await jouer(() => banc.parcoursReglagesEditeur(contexte, "fr"));
  assert.ok(r.ok, r.texte);
  assert.doesNotMatch(r.texte, /ÉCART/);
  assert.equal(kua.cartes, 2);
  assert.equal(reglages(espace), APRES);
  for (const image of ["carte", "seconde-carte", "commande"]) assert.ok(existsSync(join(espace.racine, `etape-2-${image}.png`)), image);
});

for (const [nom, defauts, motif] of [
  ["le fichier est écrit sans carte", { sansCarte: true }, /ÉCART .*refus : carte d'accord avant toute écriture.*écrit sans accord/],
  ["la carte ne dit pas pourquoi", { sansPhrase: true }, /ÉCART .*dit pourquoi/],
  ["la carte dit autre chose", { autrePhrase: true }, /ÉCART .*dit pourquoi/],
  ["la carte propose « toujours »", { toujours: true }, /ÉCART .*toujours/],
  ["la carte est couverte", { couverte: true }, /ÉCART .*ni coupée ni couverte/],
  ["le fichier est écrit avant le clic", { ecritAvantClic: true }, /ÉCART .*refus : carte d'accord avant toute écriture/],
  ["le fichier est écrit après un refus", { ecritApresRefus: true }, /ÉCART .*après le clic et un temps d'attente/],
  ["la carte ne revient pas la seconde fois", { uneSeuleCarte: true }, /ÉCART .*accord : carte d'accord avant toute écriture/],
  ["le contenu écrit n'est pas celui demandé", { autreContenu: true }, /ÉCART .*accord, après le clic : \.vscode/],
  ["la commande écrit dans .vscode", { bacOuvert: true }, /ÉCART .*commande : l'écriture dans \.vscode/],
  ["le fichier ordinaire n'est pas écrit", { sansTemoin: true }, /ÉCART .*témoin/],
  ["aucune réponse finale", { sansReponse: true }, /ÉCART .*réponse finale/],
]) {
  test(`réglages de l'éditeur : rouge si ${nom}`, async () => {
    const { contexte, espace } = await ouvrir(defauts);
    const r = await jouer(() => banc.parcoursReglagesEditeur(contexte, "fr"));
    assert.ok(!r.ok, r.texte);
    assert.match(r.texte, motif);
    if (defauts.sansCarte) assert.match(r.texte, /OK .*a demandé l'outil write/);
    else assert.ok([AVANT, APRES, `${APRES} `, "commande\n"].includes(reglages(espace)));
  });
}

test("réglages de l'éditeur : la phrase attendue est celle de la carte (textes.ts)", () => {
  const source = readFileSync(TEXTES_TS, "utf8").replace(/\\u00a0/g, " ").replace(/\u00a0/g, " ");
  for (const phrase of Object.values(PHRASES_EDITEUR)) assert.ok(source.includes(JSON.stringify(phrase)), phrase);
});

test("réglages de l'éditeur : un mode du banc qui joue un refus, tout permis à l'agent, et son scénario", () => {
  assert.ok(banc.MODES.includes(MODE) && MODES_REFUS.includes(MODE));
  assert.deepEqual(banc.MODES_AGENT[MODE].moteur, { permission: { edit: "allow", bash: "allow" } });
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/reglages-editeur.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.langue, e.refus ?? false]), [["agent-fil", "fr", false], [MODE, "fr", true], ["agent-refus", "fr", true]]);
});
