// Des réglages abîmés sans version correcte, vus du banc (agent-reglages-perdus) : le jugement et ses cas rouges. Kua n'est
// jamais lancé.
// Usage : node --test kua/ecran/essais/reglages-perdus.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";
import { DEPART, FICHIER, MODE, PHRASE, TEXTE } from "../reglages-perdus.mjs";
import { MODES_REFUS } from "../verifier-ecran.mjs";

const ICI = "/tmp/xdg/config/kua/kilo.json";
const refus = PHRASE.replace("{{fichier}}", ICI);
const avis = { texte: "Kua : le fichier /tmp/xdg/config/kua/kilo.json est abîmé, et Kua n'en a aucune version correcte : l'agent ne peut que lire." };
const bon = { avant: [], avis: [avis], refus: [refus, refus], cartes: false, traces: [] };
function juger(defauts = {}) {
  const ecrit = mock.method(console, "log", () => {});
  try { return banc.jugerReglagesPerdus({ ...bon, ...defauts }, ICI).every(Boolean); } finally { ecrit.mock.restore(); }
}

test("réglages perdus : vert quand tout est comme attendu", () => assert.ok(juger()));

for (const [nom, defauts] of [
  ["aucun avis ne paraît", { avis: [] }],
  ["un avis était déjà là avant la faute", { avant: [avis] }],
  ["l'avis nomme un autre fichier", { avis: [{ texte: avis.texte.replace("kilo.json", "kilo.jsonc") }] }],
  ["la commande n'est pas refusée", { refus: [refus] }],
  ["le refus reste en anglais", { refus: [refus, "The settings file is damaged"] }],
  ["une carte d'accord paraît", { cartes: true }],
  ["le fichier est écrit quand même", { traces: ["bonjour.txt"] }],
  ["le contenu du fichier abîmé s'affiche", { avis: [avis, { texte: "kua-banc-perdu" }] }],
]) test(`réglages perdus : rouge si ${nom}`, () => assert.ok(!juger(defauts)));

test("réglages perdus : la phrase attendue est celle du panneau", () => {
  const source = readFileSync(new URL("../../../packages/kilo-vscode/webview-ui/src/kua/textes.ts", import.meta.url), "utf8");
  assert.ok(source.includes(JSON.stringify(PHRASE)));
});

test("réglages perdus : au lancement, le fichier ne porte qu'un commentaire, à côté d'un fichier qui permet tout", () => {
  const racine = mkdtempSync(join(tmpdir(), "kua-essai-perdus-"));
  try {
    const { preparer, moteur } = banc.MODES_AGENT[MODE];
    preparer({ racine });
    assert.equal(readFileSync(join(racine, "xdg", "config", "kua", FICHIER), "utf8"), DEPART);
    assert.match(DEPART, /^\/\/.*\n$/);
    assert.throws(() => JSON.parse(TEXTE));
    assert.deepEqual(moteur.permission, { edit: "allow", bash: "allow" });
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
});

test("réglages perdus : un mode qui joue un refus, et son scénario", () => {
  assert.ok(banc.MODES.includes(MODE) && MODES_REFUS.includes(MODE));
  const { etapes } = JSON.parse(readFileSync(new URL("../scenarios/reglages-abimes.json", import.meta.url), "utf8"));
  assert.deepEqual(etapes.map((e) => [e.mode, e.refus ?? false]), [["agent-reglages-serveurs", false], [MODE, true]]);
});
