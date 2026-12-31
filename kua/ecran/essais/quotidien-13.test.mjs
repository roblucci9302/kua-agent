// L'agent se sert du navigateur intégré : ce qui se juge sans Kua.
// Usage : node --test kua/ecran/essais/quotidien-13.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q13 from "../quotidien-13.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(ICI, ...chemin), "utf8");
const FAUX = lire("..", "..", "observer", "faux_modele.py");
const MODE = "agent-navigateur";

test("le mode, son témoin qui ne change que la page, et la seule ligne en écart", () => {
  for (const [mode, temoin] of [[MODE, false], [`${MODE}-temoin`, true]]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
  }
  assert.deepEqual(banc.MODES_AGENT[MODE].moteur, banc.MODES_AGENT[`${MODE}-temoin`].moteur);
  assert.deepEqual(q13.LIGNES_TEMOIN[MODE], ["la page montre ce que l'agent a fait"]);
  assert.ok(lire("..", "quotidien-13.mjs").includes("juger(LIGNES_TEMOIN[NAVIGATEUR][0]"));
});

test("aucun réglage du navigateur ni accord d'ouverture n'est posé", () => {
  const module = lire("..", "quotidien-13.mjs");
  assert.ok(!/reglerProfil|browserAutomation/.test(module));
  assert.deepEqual(banc.MODES_AGENT[MODE].moteur, { permission: { edit: "allow", bash: "allow" } });
});

test("la page, les saisies et les textes sont ceux du faux modèle", () => {
  for (const temoin of [false, true]) assert.ok(FAUX.includes(`"${q13.pageDuBanc(temoin)}": _page_de_salut("${temoin ? "non" : "oui"}")`));
  for (const texte of [q13.FIN, q13.SANS_REPERE, ...Object.values(q13.SAISIE), ...Object.values(q13.ELEMENTS).flat()]) assert.ok(FAUX.includes(texte), texte);
});

/** Le script de la page, joué sur une page de remplacement : ce qu'elle montre et ce qu'elle envoie au clic. */
function cliquer(montrer) {
  const script = FAUX.match(/SCRIPT_SALUT = """\n([\s\S]*?)"""/)[1];
  let clic;
  const page = {
    saluer: { addEventListener: (_type, fonction) => { clic = fonction; } },
    prenom: { value: q13.SAISIE.prenom },
    ville: { value: q13.SAISIE.ville },
    resultat: { dataset: { montrer }, textContent: "" },
  };
  const envois = [];
  new Function("document", "fetch", script)({ getElementById: (id) => page[id] }, (adresse) => envois.push(adresse));
  assert.equal(page.resultat.textContent, "", "rien avant le clic");
  clic();
  return { montre: page.resultat.textContent, envois };
}

test("la page montre les valeurs saisies au clic ; le témoin envoie la demande sans rien montrer", () => {
  assert.deepEqual(cliquer("oui"), { montre: q13.RESULTAT, envois: [q13.CLIC_RECU] });
  assert.deepEqual(cliquer("non"), { montre: "", envois: [q13.CLIC_RECU] });
});

test("les repères se lisent au rôle et au nom", () => {
  const releve = '- generic [ref=e2]:\n  - textbox "Prénom" [active] [ref=e4]: Awa\n  - \'combobox "Ville" [ref=f1e5]\':\n  - button "Saluer" [ref=e6] [cursor=pointer]';
  assert.equal(q13.etatReleve(releve), q13.RELEVE_ENTIER);
  assert.equal(q13.repere(releve, "combobox", "Ville"), "f1e5");
  // Un élément sans repère ne prend pas celui de la ligne suivante.
  assert.equal(q13.repere('- textbox "Prénom"\n- button "Saluer" [ref=e6]', "textbox", "Prénom"), undefined);
});

test("les gestes se jugent à leurs noms, sans réglage brut", () => {
  const bon = "Lire la page Remplir un champ Prénom Choisir dans une liste Ville Cliquer Saluer";
  assert.equal(q13.nomsDesGestes(bon), "entiers");
  assert.equal(q13.nomsDesGestes(bon.replace("Cliquer", "")), "il manque : Cliquer");
  assert.equal(q13.nomsDesGestes(`${bon} action=click`), "un réglage brut paraît");
  assert.match(q13.nomsDesGestes(""), /^il manque/);
  const seuil = lire("..", "..", "..", "packages", "kilo-vscode", "webview-ui", "src", "kua", "largeurs-gestionnaire.ts");
  assert.ok(seuil.includes(`LARGEUR_CONVERSATION = ${q13.LARGEUR_LISIBLE}`));
});

test("les résultats d'outils sont ceux de la demande la plus complète, un par geste", () => {
  const demande = (...retours) => ({ corps: { messages: [{ role: "user", content: "x" }, ...retours.map((content) => ({ role: "tool", content }))] } });
  assert.deepEqual(q13.resultatsDOutils([demande("a"), demande("a", [{ type: "text", text: "b" }]), demande()]), ["a", "b"]);
  assert.deepEqual(q13.resultatsDOutils([]), []);
});

test("un témoin qui n'atteint pas son geste dit « pas pu vérifier »", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q13.installerQuotidien13(sans);
  await assert.rejects(sans.MESURES[`${MODE}-temoin`](null, { etat: {}, modeAgent: { temoin: true } }), sans.EchecDemarrage);
});

test("les scénarios jouent le mode, et un seul témoin", () => {
  const modes = (nom) => JSON.parse(lire("..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);
  assert.deepEqual(modes("navigateur-agent"), [MODE, "agent-fil", "agent-refus"]);
  assert.deepEqual(modes("temoin-navigateur-agent"), ["agent-refus", `${MODE}-temoin`]);
});
