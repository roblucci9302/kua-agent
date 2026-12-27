// La page « Serveurs MCP » (reglages-serveurs.mjs) : ce qui se juge sans Kua. Chaque point a son cas rouge.
// Usage : node --test kua/ecran/essais/reglages-serveurs.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import {
  ANCIEN, ANCIEN_FICHIER, CLE, DU_PROJET, exprRangee, exprVue, FICHIER_CASSE, jugerAvisCasse, jugerBascule, jugerEcriture, jugerEnregistrement, jugerFichierOuvert,
  jugerInchange, jugerLectureSeule, jugerListe, jugerRienChezLui, lireReglages, MARQUE_PROJET, MIEN, MODE, MODE_TEMOIN, NOUVEAU,
  PASSAGES, preparerProjet, REFERENCE, SERVEUR_MINI, UTILISATEUR,
} from "../reglages-serveurs.mjs";
import * as serveurs from "../reglages-serveurs.mjs";
import { document, evaluer, h } from "./document.mjs";

const rouges = (lignes) => lignes.filter((l) => !l.ok).map((l) => l.nom);
const temporaire = (jouer) => {
  const racine = mkdtempSync(join(tmpdir(), "kua-essai-serveurs-"));
  try { return jouer(racine); } finally { rmSync(racine, { recursive: true, force: true }); }
};

test("serveurs : le mode et son témoin sont branchés dans le banc", () => {
  for (const mode of [MODE, MODE_TEMOIN]) {
    assert.ok(banc.MODES.includes(mode), mode);
    assert.equal(banc.MODES_AGENT[mode].langue, "fr", mode);
  }
  assert.deepEqual(banc.MODES_AGENT[MODE].passages, PASSAGES);
  assert.deepEqual(banc.MODES_AGENT[MODE].moteur.reglages, UTILISATEUR);
});

test("serveurs : le premier lancement a le fichier cassé, le second non", () => {
  temporaire((racine) => {
    for (const [rang, casse] of [true, false].entries()) {
      const dossier = join(racine, `essai-${rang}`);
      mkdirSync(dossier);
      preparerProjet({ dossier }, { casse });
      assert.equal(existsSync(join(dossier, FICHIER_CASSE)), casse);
      if (casse) assert.throws(() => JSON.parse(readFileSync(join(dossier, FICHIER_CASSE), "utf8")));
      const lu = JSON.parse(readFileSync(join(dossier, ANCIEN_FICHIER), "utf8"));
      assert.ok(lu.mcpServers[DU_PROJET].args.includes(MARQUE_PROJET));
    }
  });
});

test("serveurs : le petit serveur répond à l'ouverture", () => {
  temporaire((racine) => {
    const script = join(racine, "serveur.mjs");
    writeFileSync(script, SERVEUR_MINI);
    const input = `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "v" } })}\n`
      + `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`;
    const reponses = execFileSync(process.execPath, [script], { input, encoding: "utf8", timeout: 10_000 }).trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(reponses.map((r) => r.id), [1, 2]);
    assert.equal(reponses[0].result.protocolVersion, "v");
    assert.deepEqual(reponses[1].result.tools, []);
  });
});

test("serveurs : seuls les fichiers de réglages sont relevés", () => {
  temporaire((racine) => {
    for (const dossier of ["essai/.kilo", "xdg/config/kua/node_modules", "home"]) mkdirSync(join(racine, dossier), { recursive: true });
    for (const fichier of ["essai/.kilo/mcp.json", "essai/exemple.ts", "xdg/config/kua/kilo.jsonc", "xdg/config/kua/node_modules/config.json", "home/autre.txt"]) writeFileSync(join(racine, fichier), "{}");
    assert.deepEqual(Object.keys(lireReglages(racine)).sort(), ["essai/.kilo/mcp.json", "xdg/config/kua/kilo.jsonc"]);
  });
});

const CHEZ = "xdg/config/kua/kilo.jsonc";
const chez = (mcp = UTILISATEUR.mcp, reste = {}) => `// Profil.\n${JSON.stringify({ permission: { edit: "allow" }, mcp, ...reste }, null, 2)}\n`;
const mien = (modifs) => ({ [MIEN]: { ...UTILISATEUR.mcp[MIEN], command: [UTILISATEUR.mcp[MIEN].command[0], NOUVEAU], ...modifs } });
const enregistre = (texte, autres = {}) => rouges(jugerEnregistrement({ [CHEZ]: chez() }, { [CHEZ]: texte, ...autres }, CHEZ));

test("serveurs, point 1 : changé là et là seulement", () => {
  assert.deepEqual(enregistre(chez(mien({}), { $schema: "x" })), []);
  assert.deepEqual(enregistre(chez()), ["l'argument changé est dans son fichier"]);
  assert.deepEqual(enregistre(chez(mien({ environment: { [CLE]: "" } }))), ["la référence {env:…} est restée telle quelle", "rien d'autre n'a bougé dans son fichier"]);
  assert.deepEqual(enregistre(chez(mien({}), { model: "x" })), ["rien d'autre n'a bougé dans son fichier"]);
  assert.deepEqual(enregistre(chez(mien({})), { "essai/.kilo/kilo.jsonc": "{}" }), ["aucun autre fichier de réglages n'a changé"]);
  assert.equal(enregistre("{ cassé").length, 1);
});

const BONNE_VUE = { phrase: "Ce réglage est défini dans .kilo/mcp.json : c'est là qu'il se modifie.", survol: "/tmp/essai/.kilo/mcp.json", champs: 4, actifs: 0,
  valeurs: [`/x/serveur.mjs\n${MARQUE_PROJET}`], retraits: 0, ouvrir: true };

test("serveurs, point 2 : la lecture seule sait dire non", () => {
  assert.deepEqual(rouges(jugerLectureSeule(BONNE_VUE, true)), []);
  for (const [modif, nom] of [[{ survol: "" }, "le chemin complet au survol"], [{ phrase: "" }, "phrase claire avec le chemin depuis le projet"], [{ phrase: "Ce réglage est défini dans un fichier." }, "phrase claire avec le chemin depuis le projet"],
    [{ actifs: 1 }, "tous les champs sont grisés"], [{ champs: 0 }, "tous les champs sont grisés"], [{ valeurs: [] }, "la définition du projet est montrée"],
    [{ retraits: 1 }, "pas de bouton de retrait sur sa page"], [{ ouvrir: false }, "bouton « Ouvrir le fichier »"]]) {
    assert.deepEqual(rouges(jugerLectureSeule({ ...BONNE_VUE, ...modif }, true)), [nom], nom);
  }
  assert.deepEqual(rouges(jugerLectureSeule(BONNE_VUE, false)), ["pas de retrait depuis la liste"]);
  assert.equal(rouges(jugerLectureSeule(null, null)).length, 1);
});

test("serveurs, point 2 : « Ouvrir le fichier » doit ouvrir ce fichier-là", () => {
  const bon = { nom: "mcp.json", texte: `"${DU_PROJET}" "${MARQUE_PROJET}"` };
  assert.deepEqual(rouges(jugerFichierOuvert(bon)), []);
  for (const faux of [null, { ...bon, nom: "exemple.ts" }, { ...bon, texte: "{}" }]) assert.equal(rouges(jugerFichierOuvert(faux)).length, 1);
});

test("serveurs, point 3 : éteint et rallumé, toujours là, rien chez l'utilisateur", () => {
  assert.deepEqual(rouges(jugerBascule("éteint", { allume: false }, false)), []);
  assert.equal(rouges(jugerBascule("éteint", { allume: true }, false)).length, 1);
  assert.equal(rouges(jugerBascule("éteint", null, false)).length, 2);
  const nom = "rien de sa définition n'est chez l'utilisateur";
  assert.deepEqual(rouges(jugerRienChezLui({ [CHEZ]: chez(), "essai/.kilo/mcp.json": MARQUE_PROJET })), []);
  assert.deepEqual(rouges(jugerRienChezLui({ [CHEZ]: chez({ [DU_PROJET]: { enabled: false } }) })), []);
  assert.deepEqual(rouges(jugerRienChezLui({ [CHEZ]: chez({ [DU_PROJET]: { type: "local", command: ["x"] } }) })), [nom]);
  assert.deepEqual(rouges(jugerRienChezLui({ [CHEZ]: chez({ servers: { [DU_PROJET]: { command: ["x"] } } }) })), [nom]);
  assert.deepEqual(rouges(jugerRienChezLui({ [CHEZ]: chez(), "home/.kilo/mcp.json": JSON.stringify({ args: [MARQUE_PROJET] }) })), [nom]);
  assert.deepEqual(rouges(jugerRienChezLui({})), [nom], "rien lu ne prouve rien");
  assert.equal(rouges(jugerInchange({ a: "1" }, { a: "2" }, "a", "x")).length, 1);
  assert.equal(rouges(jugerInchange({}, {}, "a", "x")).length, 1);
});

test("serveurs, point 4 : les autres serveurs sont montrés", () => {
  assert.deepEqual(rouges(jugerListe([MIEN, DU_PROJET])), []);
  assert.equal(rouges(jugerListe([MIEN])).length, 1);
  assert.equal(rouges(jugerListe([])).length, 2);
});

const DOC = "document.getElementById('active-frame').contentDocument";
const panneau = (...enfants) => document(h("body", {}, h("div", { "data-component": "tabs", "data-variant": "settings", large: 300 },
  h("div", { "data-slot": "tabs-content", large: 200 }, ...enfants))));

test("serveurs : la ligne d'un serveur dit son interrupteur et son retrait", () => {
  const ligne = (nom, attributs) => h("div", {}, h("div", {}, h("div", {}, nom)), h("input", { role: "switch" }), h("button", { "data-icon": "close", ...attributs }));
  const page = () => panneau(h("div", {}, ligne(MIEN, {}), ligne(DU_PROJET, { disabled: true })));
  const lire = (nom) => evaluer(exprRangee(DOC, banc.OUTILS_PAGE, nom), page());
  assert.equal(lire(DU_PROJET).retraitInactif, true);
  assert.equal(lire(MIEN).retraitInactif, false);
  assert.equal(lire("absent"), null);
});

test("serveurs : la page d'un serveur dit ses champs actifs et ses retraits", () => {
  const champ = (balise, value) => Object.assign(h(balise, {}), { value });
  const lire = (ferme) => evaluer(exprVue(DOC, banc.OUTILS_PAGE), panneau(h("button", { "data-icon": "arrow-left" }),
    h("div", { "data-kua": "serveur-lecture" }, h("p", {}, "Ce réglage est défini dans x"), h("button", {}, "Ouvrir le fichier")),
    h("fieldset", ferme ? { disabled: true } : {}, champ("input", "node"), champ("textarea", ANCIEN))));
  assert.deepEqual([lire(true).champs, lire(true).actifs, lire(true).retraits, lire(true).ouvrir], [2, 0, 0, true]);
  assert.equal(lire(false).actifs, 2);
  assert.deepEqual(lire(true).valeurs, ["node", ANCIEN]);
  assert.equal(evaluer(exprVue(DOC, banc.OUTILS_PAGE), panneau(h("p", {}, "liste"))), null);
});

test("serveurs : chaque scénario joue un refus puis son parcours", () => {
  const scenarios = join(dirname(fileURLToPath(import.meta.url)), "..", "scenarios");
  for (const [fichier, mode] of [["reglages-serveurs.json", MODE], ["temoin-reglages-serveurs.json", MODE_TEMOIN]]) {
    const { etapes } = JSON.parse(readFileSync(join(scenarios, fichier), "utf8"));
    assert.deepEqual(etapes.map((e) => e.mode), ["agent-refus", mode]);
    assert.equal(etapes[0].refus, true);
  }
});

test("serveurs : un enregistrement qui n'écrit rien ou ne répond pas est rouge", () => {
  const [ecrit, barre] = ["« enabled » écrit dans le fichier du projet", "barre d'enregistrement partie"];
  assert.equal(jugerEcriture(ecrit, true, true).length, 2);
  assert.deepEqual(rouges(jugerEcriture(ecrit, true, true)), []);
  assert.deepEqual(rouges(jugerEcriture(ecrit, false, true)), [ecrit]);
  assert.deepEqual(rouges(jugerEcriture(ecrit, true, false)), [barre]);
});

const AVIS_BON = { texte: "Kua : le fichier .kilo/kilo.jsonc est mal écrit, puis « Recharger ».", boutons: ["Ouvrir le fichier"] };

test("serveurs : l'avis du fichier cassé est jugé sur son texte, son bouton et ce qu'il tait", () => {
  assert.equal(jugerAvisCasse([AVIS_BON]).length, 3);
  assert.deepEqual(rouges(jugerAvisCasse([AVIS_BON])), []);
  const noms = ["l'avis nomme le fichier et dit de recharger", "bouton « Ouvrir le fichier » sur l'avis", "l'avis ne recopie pas le fichier"];
  assert.deepEqual(rouges(jugerAvisCasse([])), noms.slice(0, 2));
  assert.deepEqual(rouges(jugerAvisCasse([{ ...AVIS_BON, texte: "Config file is not valid" }])), noms.slice(0, 2));
  assert.deepEqual(rouges(jugerAvisCasse([{ ...AVIS_BON, boutons: [] }])), [noms[1]]);
  assert.deepEqual(rouges(jugerAvisCasse([AVIS_BON, { texte: "kua-banc-casse", boutons: [] }])), [noms[2]]);
});

test("serveurs : le fichier de l'utilisateur s'abîme sans rien perdre d'autre que sa fin", () => {
  const texte = JSON.stringify({ mcp: { a: {} } }, null, 2);
  assert.throws(() => JSON.parse(serveurs.abimer(texte)));
  assert.ok(texte.startsWith(serveurs.abimer(texte)) && serveurs.abimer(texte).length > 10);
});

const FICHIER_A_MOI = "xdg/config/kua/kilo.jsonc";
const AVIS_ABIME = {
  texte: "Réglages : le fichier ~/.config/kua/kilo.jsonc est abîmé : Kua utilise sa dernière version correcte, et tes derniers changements ne s'appliquent pas.",
  boutons: ["Ouvrir le fichier"],
};

test("serveurs : l'avis du fichier de l'utilisateur abîmé est jugé sur son texte, son bouton et ce qu'il tait", () => {
  const noms = ["l'avis dit que la dernière version correcte sert", "bouton « Ouvrir le fichier » sur cet avis", "cet avis ne recopie pas le fichier"];
  assert.equal(serveurs.jugerAvisAbime([AVIS_ABIME], FICHIER_A_MOI).length, 3);
  assert.deepEqual(rouges(serveurs.jugerAvisAbime([AVIS_ABIME], FICHIER_A_MOI)), []);
  assert.deepEqual(rouges(serveurs.jugerAvisAbime([], FICHIER_A_MOI)), noms.slice(0, 2));
  assert.deepEqual(rouges(serveurs.jugerAvisAbime([AVIS_BON], FICHIER_A_MOI)), noms.slice(0, 2));
  assert.deepEqual(rouges(serveurs.jugerAvisAbime([{ ...AVIS_ABIME, boutons: [] }], FICHIER_A_MOI)), [noms[1]]);
  assert.deepEqual(rouges(serveurs.jugerAvisAbime([AVIS_ABIME, { texte: NOUVEAU, boutons: [] }], FICHIER_A_MOI)), [noms[2]]);
});

test("serveurs : le réglage d'avant est en vigueur quand la page du serveur le montre encore", () => {
  const bonne = { valeurs: ["kua-banc-commande-absente", NOUVEAU], phrase: "Ce réglage est défini dans ~/.config/kua/kilo.jsonc : c'est là qu'il se modifie.", ouvrir: true };
  const noms = ["fichier abîmé : le dernier réglage enregistré reste en vigueur", "la page du serveur nomme le fichier abîmé, et l'ouvre"];
  assert.deepEqual(rouges(serveurs.jugerEnVigueur(bonne, FICHIER_A_MOI)), []);
  assert.deepEqual(rouges(serveurs.jugerEnVigueur(null, FICHIER_A_MOI)), noms);
  for (const valeurs of [[], [ANCIEN]]) assert.deepEqual(rouges(serveurs.jugerEnVigueur({ ...bonne, valeurs }, FICHIER_A_MOI)), noms.slice(0, 1));
  for (const faux of [{ phrase: "Ce serveur MCP est réglé par ton organisation ou l'administrateur de ton Mac." }, { phrase: "" }, { ouvrir: false }])
    assert.deepEqual(rouges(serveurs.jugerEnVigueur({ ...bonne, ...faux }, FICHIER_A_MOI)), noms.slice(1));
});

// L'éditeur retire un avis de l'écran au bout de 12 s et le garde dans la cloche : une machine lente y arrive trop tard.
const AVIS_RECHARGER = { texte: "Réglages : .kilo/kilo.jsonc est mal écrit. « Recharger »", boutons: ["Ouvrir le fichier"] };
const recharger = (vus) => vus.some((un) => un.texte.includes("Recharger"));
/** L'éditeur : ce qui est à l'écran, ce que la cloche garde, et les clics sur la cloche. */
const editeurAvec = ({ ecran = [], cloche = [] }) => {
  const vu = { clics: 0, ouverte: false };
  return { vu, lire: async () => (vu.ouverte ? [...ecran, ...cloche] : ecran), ouvrirCloche: async () => { vu.clics++; vu.ouverte = !vu.ouverte; return {}; } };
};

test("avis : rangé dans la cloche, il y est cherché, et la cloche n'est ouverte qu'une fois", async () => {
  const e = editeurAvec({ cloche: [AVIS_RECHARGER] });
  const lire = serveurs.avisOuCloche(e.lire, e.ouvrirCloche, recharger);
  assert.deepEqual(await lire(), [AVIS_RECHARGER]);
  assert.deepEqual(await lire(), [AVIS_RECHARGER]);
  assert.equal(e.vu.clics, 1);
});
test("avis : encore à l'écran, la cloche n'est pas touchée", async () => {
  const e = editeurAvec({ ecran: [AVIS_RECHARGER] });
  assert.deepEqual(await serveurs.avisOuCloche(e.lire, e.ouvrirCloche, recharger)(), [AVIS_RECHARGER]);
  assert.equal(e.vu.clics, 0);
});
test("avis : ni à l'écran ni dans la cloche, le jugement reste rouge", async () => {
  const e = editeurAvec({});
  const lire = serveurs.avisOuCloche(e.lire, e.ouvrirCloche, recharger);
  await lire();
  assert.equal(jugerAvisCasse(await lire())[0].ok, false);
  assert.equal(e.vu.clics, 1);
});
test("avis : la cloche introuvable se cherche encore à la lecture suivante", async () => {
  let clics = 0;
  const lire = serveurs.avisOuCloche(async () => [], async () => (++clics < 2 ? null : {}), recharger);
  for (let i = 0; i < 4; i++) await lire();
  assert.equal(clics, 2);
});

test("serveurs : le modèle du composeur ne change pas, même un instant, pendant « Recharger »", () => {
  const nom = "le composeur montre le même modèle pendant et après « Recharger »";
  const [MODELE, AUTRE] = banc.MODELES_ANNONCES;
  const AUCUN = "Sélectionner un modèle";
  const juger = (vus) => rouges(serveurs.jugerModele(vus, banc.MODELES_ANNONCES));
  assert.deepEqual(juger([MODELE]), []);
  for (const vus of [[MODELE, AUCUN, MODELE], [MODELE, AUTRE], [MODELE, null], [AUCUN], [null], [], null]) assert.deepEqual(juger(vus), [nom], JSON.stringify(vus));

  const etiquette = h("span", { class: "model-selector-trigger-label" }, ` ${MODELE} `);
  const corps = h("body", {}, h("div", { class: "prompt-selector", "data-part": "model" }, etiquette));
  let change;
  corps.defaultView = { MutationObserver: class { constructor(suite) { change = suite; } observe() {} } };
  const page = document(corps);
  const vus = () => evaluer(serveurs.exprModelesVus(DOC), page);
  assert.equal(vus(), null, "jamais suivi");
  assert.equal(evaluer(serveurs.exprSuivreModele(DOC, banc.OUTILS_PAGE), page), true);
  change();
  assert.deepEqual(vus(), [MODELE]);
  assert.equal(evaluer(serveurs.exprSuivreModele(DOC, banc.OUTILS_PAGE), document(null)), false);
});
