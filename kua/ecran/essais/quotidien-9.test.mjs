// Gestes quotidiens, neuvième série : ce qui se juge sans Kua. Les modes et leurs témoins, les textes partagés avec le faux
// modèle, les scénarios. Usage : node --test kua/ecran/essais/quotidien-9.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as banc from "../mesurer-coque.mjs";
import * as q9 from "../quotidien-9.mjs";

const NOMS = ["agent-ligne-commande", "editeur-extension"];
const ICI = dirname(fileURLToPath(import.meta.url));
const lire = (...chemin) => readFileSync(join(...chemin), "utf8");
const faux = lire(ICI, "..", "..", "observer", "faux_modele.py");
const dit = (mot) => assert.ok(faux.includes(JSON.stringify(mot).slice(1, -1)), mot);
const modes = (nom) => JSON.parse(lire(ICI, "..", "scenarios", `${nom}.json`)).etapes.map((e) => e.mode);

test("quotidien 9 : les modes, leurs témoins et la ligne que chacun doit mettre en écart", () => {
  assert.deepEqual(Object.keys(q9.LIGNES_TEMOIN), NOMS);
  const source = lire(ICI, "..", "quotidien-9.mjs");
  for (const nom of NOMS) {
    for (const [mode, temoin] of [[nom, false], [`${nom}-temoin`, true]]) {
      assert.ok(banc.MODES.includes(mode), mode);
      assert.equal(banc.MODES_AGENT[mode].temoin, temoin, mode);
    }
    assert.ok(source.includes(`(LIGNES_TEMOIN["${nom}"][0]`), nom);
  }
});

test("quotidien 9 : la commande lance le moteur livré et rend son code de sortie", () => {
  const commande = q9.commandeLigne("/App Kua/bin/kua", false);
  assert.ok(commande.startsWith(`"/App Kua/bin/kua" run --model ${q9.MODELE} "kua-scenario:conv-ligne `), commande);
  assert.ok(commande.endsWith("; echo LIGNE-CODE=$?"), commande);
  assert.ok(q9.commandeLigne("kua", true).includes("kua-scenario:conv-ligne-temoin "));
  // La commande tapée ne porte ni la réponse ni un code lu : l'écran ne les montre que si le moteur les rend.
  assert.ok(!commande.includes(q9.LIGNE.reponse));
  assert.equal(q9.codeDeSortie(commande), "aucun");
});

test("quotidien 9 : la réussite demande le fichier, la réponse et le code 0, dits dans les mêmes mots", () => {
  const ecran = `${q9.LIGNE.reponse} C'est fait.LIGNE-CODE=0`;
  assert.equal(q9.etatLigne(q9.LIGNE.contenu, ecran), q9.LIGNE_REUSSIE);
  assert.equal(q9.etatLigne("", ecran), "fichier : non, réponse : oui, code de sortie : 0");
  assert.equal(q9.etatLigne(q9.LIGNE.contenu, "LIGNE-CODE=1"), "fichier : oui, réponse : non, code de sortie : 1");
  assert.equal(q9.etatLigne(q9.LIGNE.contenu, q9.LIGNE.reponse), "fichier : oui, réponse : oui, code de sortie : aucun");
});

test("quotidien 9 : le faux modèle s'ajoute aux réglages jetables sans rien retirer", () => {
  const avant = '// Profil jetable du banc.\n{ "permission": { "edit": "allow" } }\n';
  const apres = JSON.parse(q9.avecFournisseur(avant, 4321));
  assert.deepEqual(apres.permission, { edit: "allow" });
  const [fournisseur, modele] = q9.MODELE.split("/");
  assert.equal(apres.provider[fournisseur].options.baseURL, "http://127.0.0.1:4321/v1");
  assert.ok(apres.provider[fournisseur].models[modele]);
});

test("quotidien 9 : l'extension n'est installée et active qu'avec son dossier et son état à l'écran", () => {
  const dossier = [`${q9.EXTENSION}-2.25.1-universal`, "extensions.json"];
  const active = { installer: false, gerer: true, desactivee: false };
  assert.equal(q9.etatExtension(dossier, active), q9.EXTENSION_REUSSIE);
  assert.equal(q9.etatExtension([], { installer: true, gerer: false, desactivee: false }), "dossier : absent, panneau : à installer");
  assert.equal(q9.etatExtension(dossier, { ...active, desactivee: true }), "dossier : présent, panneau : désactivée");
  assert.equal(q9.etatExtension(dossier, null), "dossier : présent, panneau : absente de la liste");
});

test("quotidien 9 : la recherche porte l'identifiant exact, et le banc sait l'écrire", () => {
  assert.equal(q9.RECHERCHE, `@id:${q9.EXTENSION}`);
  assert.match(lire(ICI, "..", "mesurer-coque.mjs"), /async function chercherExtensions\(client, texte = RECHERCHE_EXTENSIONS\)/);
});

test("quotidien 9 : un témoin qui n'atteint pas son geste dit « pas pu vérifier », jamais rouge ni vert", async () => {
  const sans = {
    MODES: [], MODES_AGENT: {}, MESURES: {}, delaiMs: 0, EchecDemarrage: class extends Error {},
    ligne: (nom, attendu, obtenu, ok) => ok,
    ouvrirVueAgent: async () => ({ pret: false, resultat: false }),
  };
  q9.installerQuotidien9(sans);
  for (const nom of NOMS) await assert.rejects(sans.MESURES[`${nom}-temoin`](null, { etat: {} }), sans.EchecDemarrage, nom);
});

test("quotidien 9 : le faux modèle et le banc disent les mêmes mots", () => {
  for (const mot of [q9.LIGNE.fichier, q9.LIGNE.contenu, q9.LIGNE.reponse]) dit(mot);
});

test("quotidien 9 : les scénarios jouent les modes, et un témoin chacun", () => {
  assert.deepEqual(modes("quotidien-9"), [NOMS[0], NOMS[1], "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-9-extension"), [`${NOMS[1]}-temoin`, "agent-refus"]);
  assert.deepEqual(modes("temoin-quotidien-9-ligne-commande"), [`${NOMS[0]}-temoin`, "agent-refus"]);
});
