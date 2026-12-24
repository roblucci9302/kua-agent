// Le banc passe par la passerelle locale (M4b-1) : la vraie passerelle et le vrai faux modèle sont lancés comme par le
// banc, puis le jugement du parcours agent-passerelle est éprouvé sur des journaux écrits à la main. Kua n'est jamais lancé.
// Usage : node --test kua/ecran/essais/agent-passerelle.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";

import * as banc from "../mesurer-coque.mjs";

const racines = [];
const arrets = [];
after(async () => {
  for (const arreter of arrets) await arreter();
  racines.forEach((r) => rmSync(r, { recursive: true, force: true }));
});
const empreinte = (texte) => createHash("sha256").update(texte).digest("hex");
const profil = { permission: { edit: "allow", bash: "ask" } };

async function preparer() {
  const espace = banc.preparerEspace(null, null);
  const etat = {};
  racines.push(espace.racine);
  arrets.push(() => banc.arreterServeurs(etat));
  return { espace, etat, env: await banc.preparerMoteur(espace, etat, profil) };
}
const demander = (env, jeton) => fetch(`${env.KUA_PASSERELLE_URL}/v1/qwen/chat/completions`, {
  method: "POST",
  headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
  body: JSON.stringify({ model: "qwen4-max", messages: [{ role: "user", content: "kua-scenario:texte Bonjour" }] }),
});

test("les modes de l'agent partent sur la passerelle locale, sans autre fournisseur, avec un jeton neuf à chaque lancement", async () => {
  const interdites = { KUA_JETON: "a", KUA_CLE_QWEN: "b", KUA_PASSERELLE_JETONS: "c" };
  Object.assign(process.env, interdites);
  const { espace, etat, env } = await preparer().finally(() => Object.keys(interdites).forEach((nom) => delete process.env[nom]));

  // Kua reçoit l'adresse et le chemin du fichier, jamais le jeton.
  assert.match(env.KUA_PASSERELLE_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.deepEqual(Object.keys(env).filter((nom) => /^KUA_/.test(nom)).sort(), ["KUA_JETON_FICHIER", "KUA_PASSERELLE_URL"]);
  const jeton = readFileSync(env.KUA_JETON_FICHIER, "utf8").trim();
  assert.equal(statSync(env.KUA_JETON_FICHIER).mode & 0o777, 0o600);
  assert.ok(jeton.length >= 32);
  assert.ok(!JSON.stringify(env).includes(jeton));
  const configuration = readFileSync(join(env.XDG_CONFIG_HOME, "kua", "kilo.jsonc"), "utf8");
  assert.deepEqual(JSON.parse(configuration.replace(/^\/\/.*\n/, "")), profil);

  // La liste, puis une demande : le faux modèle voit la clé du serveur, pas le jeton.
  const liste = await fetch(`${env.KUA_PASSERELLE_URL}/v1/modeles`, { headers: { authorization: `Bearer ${jeton}` } });
  assert.deepEqual((await liste.json()).modeles.map((m) => m.nom), banc.MODELES_ANNONCES);
  assert.equal((await demander(env, "un-autre")).status, 401);
  const reponse = await demander(env, jeton);
  assert.equal(reponse.status, 200);
  assert.equal((await reponse.json()).choices[0].message.content, "Réponse du banc d'essai de Kua.");
  assert.deepEqual(banc.lireJournalFaux(espace).map((r) => r.autorisation), [empreinte(`Bearer ${banc.CLE_SERVEUR}`)]);
  assert.deepEqual(banc.demandesRelayees(banc.lireJournalPasserelle(espace)).map((d) => [d.modele, d.statut]), [["qwen4-max", 200]]);

  // Coupée, elle ne répond plus ; relancée, elle répond à la même adresse, au même jeton.
  await etat.arreterPasserelle();
  await assert.rejects(demander(env, jeton));
  assert.equal(await etat.lancerPasserelle(), true);
  assert.equal((await demander(env, jeton)).status, 200);
  assert.equal(banc.lireJournalFaux(espace).length, 2);

  const second = await preparer();
  assert.ok(readFileSync(second.env.KUA_JETON_FICHIER, "utf8").trim() !== jeton, "le même jeton pour deux lancements");
});

// --- Le jugement ----------------------------------------------------------------------------------------------------

const JETON = "jeton-d-essai-0123456789";
const DU_SERVEUR = empreinte(`Bearer ${banc.CLE_SERVEUR}`);
const relayee = (modele, statut = 200) => ({ evenement: "fin", fournisseur: "qwen", modele, compte: "banc", statut });
const LISTE = { evenement: "fin", compte: "banc", statut: 200 };
const recue = (ecart = {}) => ({ autorisation: DU_SERVEUR, outils: ["bash"], resultats_outils: 0, corps: { messages: [] }, ...ecart });
const juger = (lignes) => {
  const ecrire = mock.method(console, "log", () => {});
  try { return lignes().every(Boolean); } finally { ecrire.mock.restore(); }
};

test("demandes : vert seulement si tout est passé par la passerelle, avec la clé du serveur", () => {
  const bonne = [[LISTE, relayee("qwen3.8-flash"), relayee("qwen4-max")], [recue({ outils: [] }), recue()]];
  const verdict = ([passerelle, faux]) => juger(() => banc.lignesDemandes(passerelle, faux, JETON));
  assert.equal(verdict(bonne), true);
  for (const [nom, cas] of Object.entries({
    "liste jamais lue": [bonne[0].slice(1), bonne[1]],
    "aucune demande au modèle principal": [bonne[0].slice(0, 2), bonne[1].slice(0, 1)],
    "deux demandes au lieu d'une": [[...bonne[0], relayee("qwen4-max")], [...bonne[1], recue()]],
    "une demande partie sans la passerelle": [bonne[0], [...bonne[1], recue()]],
    "le jeton donné au modèle": [bonne[0], [bonne[1][0], recue({ autorisation: empreinte(`Bearer ${JETON}`) })]],
    "le jeton dans une demande": [bonne[0], [bonne[1][0], recue({ corps: { messages: [{ role: "user", content: JETON }] } })]],
    "rien du tout": [[], []],
  })) assert.equal(verdict(cas), false, nom);
});

test("commande de l'agent : vert seulement si son environnement a été lu, et sans le jeton", () => {
  const resultat = (content) => [recue(), recue({ resultats_outils: 1, corps: { messages: [{ role: "user", content: "x" }, { role: "tool", content }] } })];
  const verdict = (journal) => juger(() => banc.lignesCommande(journal, JETON));
  assert.equal(verdict(resultat("HOME=/essai\nPATH=/usr/bin\n")), true);
  assert.equal(verdict(resultat([{ type: "text", text: "HOME=/essai\nPATH=/usr/bin\n" }])), true);
  assert.equal(verdict(resultat(`PATH=/usr/bin\nX=${JETON}\n`)), false, "jeton lu");
  assert.equal(verdict(resultat("commande refusée")), false, "environnement non lu");
  assert.equal(verdict([recue()]), false, "commande jamais lancée");
});

test("vitesses attendues : celles de la passerelle, écrites comme l'écran doit les montrer", async () => {
  const annonces = [{ nom: "Grand", vitesse: 2.8 }, { nom: "Rond", vitesse: 12 }, { nom: "Petit", vitesse: 1 }];
  assert.deepEqual(banc.vitessesAttendues(annonces, "fr"), { Grand: "×2,8", Rond: "×12", Petit: "×1" });
  assert.deepEqual(banc.vitessesAttendues(annonces, "en"), { Grand: "×2.8", Rond: "×12", Petit: "×1" });
  // La vraie passerelle : une vitesse par modèle, et le plus léger à 1.
  const { espace } = await preparer();
  const lues = banc.vitessesAttendues(await banc.lireAnnonces(espace), "fr");
  assert.deepEqual(Object.keys(lues), banc.MODELES_ANNONCES);
  assert.ok(Object.values(lues).includes("×1") && Object.values(lues).every((signe) => /^×\d+(,\d)?$/.test(signe)), JSON.stringify(lues));
});

test("vitesses au menu : vert seulement si chaque ligne porte la sienne, à droite du nom", () => {
  const attendues = { Grand: "×2,8", Petit: "×1" };
  const rangee = (nom, signe, aDroite = true) => ({ nom, signe, aDroite });
  const verdict = (menu, voulues = attendues) => juger(() => banc.lignesVitesses(menu, voulues));
  assert.equal(verdict([rangee("Grand", "×2,8"), rangee("Petit", "×1")]), true);
  assert.equal(verdict([rangee("Grand", "×2,8"), rangee("Grand", "×2,8"), rangee("Petit", "×1")]), true, "un modèle montré deux fois");
  for (const [nom, menu] of Object.entries({
    "vitesse absente": [rangee("Grand", null, false), rangee("Petit", "×1")],
    "vitesse d'un autre modèle": [rangee("Grand", "×1"), rangee("Petit", "×2,8")],
    "point au lieu de la virgule": [rangee("Grand", "×2.8"), rangee("Petit", "×1")],
    "ailleurs qu'à droite du nom": [rangee("Grand", "×2,8", false), rangee("Petit", "×1")],
    "fausse sur la seconde ligne du même modèle": [rangee("Grand", "×2,8"), rangee("Grand", "×3"), rangee("Petit", "×1")],
    "un modèle annoncé absent du menu": [rangee("Petit", "×1")],
    "menu vide": [],
  })) assert.equal(verdict(menu), false, nom);
  assert.equal(verdict([], {}), false, "rien d'annoncé");
});

test("recherche du jeton sur le disque : dans tout fichier, même binaire et profond ; ce qui n'est pas lisible est dit", () => {
  const racine = mkdtempSync(join(tmpdir(), "essai-jeton-"));
  racines.push(racine);
  const profond = join(racine, "xdg", "data");
  mkdirSync(profond, { recursive: true });
  writeFileSync(join(racine, "propre.txt"), "rien");
  assert.deepEqual(banc.chercherTexte(racine, JETON), { lus: 1, illisibles: [], trouves: [] });
  writeFileSync(join(profond, "kua.db-wal"), Buffer.concat([Buffer.from([0, 255, 1]), Buffer.from(JETON), Buffer.from([0])]));
  assert.deepEqual(banc.chercherTexte(racine, JETON), { lus: 2, illisibles: [], trouves: [join("xdg", "data", "kua.db-wal")] });
});

test("le parcours agent-passerelle est un mode du banc, avec sa question et sa commande", () => {
  assert.ok(existsSync(new URL("../scenarios/passerelle.json", import.meta.url)));
  assert.ok(banc.MODES.includes("agent-passerelle"));
  assert.equal(banc.MODES_AGENT["agent-passerelle"].scenario.questionCommande.startsWith("kua-scenario:printenv"), true);
});
