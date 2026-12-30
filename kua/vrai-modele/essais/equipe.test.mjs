// Coutures : ce qu'une équipe de deux modèles a le droit d'être (lancement.mjs), ce que la passerelle en sert (passerelle.mjs), et
// les réglages que Kua reçoit (jouer.mjs). Aucun modèle, aucune clé. Les modules entiers sont importés : un nom absent ne fait
// rougir que son essai.
// Usage : node --test kua/vrai-modele/essais/equipe.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { obtenirJeton } from "../../ecran/mesurer-coque.mjs";
import * as jouer from "../jouer.mjs";
import * as lancement from "../lancement.mjs";
import * as passerelle from "../passerelle.mjs";
import { CLE, LOCAL, REGLAGES, avecPasserelle, plafonner } from "./banc-passerelle.mjs";

const { DONNEES, choisir, plafondDe } = lancement;
const OUTILS = join(dirname(fileURLToPath(import.meta.url)), "..");
const EQUIPE = "sonnet-haiku";
const FAUSSE = "faux-equipe";

test("équipe : le grand et le petit viennent de la table, sous un seul plafond ; un modèle seul n'a pas de petit", () => {
  const lire = (nom) => { const { modele, petit, plafondDollars, reel } = choisir(nom); return [modele.nom, petit?.nom, plafondDollars, reel]; };
  assert.deepEqual(lire(EQUIPE), ["Claude Sonnet 5.6", "Claude Haiku 5.5", 2, true]);
  // La fausse imite la vraie, et ne joint jamais un vrai fournisseur.
  assert.deepEqual(lire(FAUSSE), ["Claude Sonnet 5.6", "Claude Haiku 5.5", 2, false]);
  for (const nom of ["faux", ...Object.keys(DONNEES.choix).filter((nom) => !DONNEES.choix[nom].petit)]) assert.equal(choisir(nom).petit, undefined, nom);
});

// Une table inventée : le grand coûte 2 $ en entrée et 10 $ en sortie.
const palier = (entree, sortie, jusqua = null) => ({ jusqua, entree, cacheLecture: entree, cacheEcriture: entree, cacheEcritureLongue: entree, sortie });
const inventer = (id, paliers, reste = {}) => ({ fournisseur: "anthropic", id, nom: `Modèle ${id}`, sortieMax: 1_000, sortieBornee: "essai", paliers, ...reste });
const INVENTEE = [
  inventer("grand", [palier(2, 10)]),
  inventer("petit", [palier(1, 5)]),
  inventer("cher-ensuite", [palier(1, 5, 100), palier(4, 20)]),
  inventer("meme-entree", [palier(2, 5)]),
  inventer("meme-sortie", [palier(1, 10)]),
  inventer("sans-prix", []),
  inventer("ferme", [palier(1, 5)], { sortieBornee: undefined }),
  inventer("bavard", [palier(1, 5)], { sortieMax: 100_000 }),
  inventer("ailleurs", [palier(1, 5)], { fournisseur: "openai" }),
  inventer("un/grand", [palier(2, 10)], { fournisseur: "openrouter" }),
  inventer("un/petit", [palier(1, 5)], { fournisseur: "openrouter" }),
  inventer("deux/petit", [palier(1, 5)], { fournisseur: "openrouter" }),
];
function former(petit, { grand = "grand", plafondDollars = 3 } = {}) {
  const seuls = INVENTEE.map(({ fournisseur, id }) => [id, { fournisseur, modele: id, plafondDollars: 3 }]);
  const { fournisseur } = INVENTEE.find(({ id }) => id === grand);
  const choix = { ...Object.fromEntries(seuls), equipe: { fournisseur, modele: grand, petit, plafondDollars }, autre: { fournisseur: "anthropic", modele: "grand", petit: "petit", plafondDollars: 3 } };
  return choisir("equipe", { ...DONNEES, fournisseursAvecCle: ["anthropic", "openai", "openrouter"], choix }, INVENTEE);
}

test("équipe : le prix se compare au premier palier, et deux modèles du même fabricant passent aussi par un intermédiaire", () => {
  assert.equal(former("petit").petit.id, "petit");
  assert.equal(former("cher-ensuite").petit.id, "cher-ensuite");
  assert.equal(former("un/petit", { grand: "un/grand" }).petit.id, "un/petit");
});

test("équipe mal formée : petit inconnu, autre fabricant, pas moins cher, pas servi : chaque refus dit lequel", () => {
  // « autre » est elle-même une équipe : elle n'exécute pas pour une autre.
  for (const petit of ["absent", "constructor", "", 3, null, "autre"]) assert.throws(() => former(petit), /petit modèle inconnu/, String(petit));
  assert.throws(() => former("ailleurs"), /même fabricant/);
  assert.throws(() => former("deux/petit", { grand: "un/grand" }), /même fabricant/);
  for (const petit of ["meme-entree", "meme-sortie", "grand"]) assert.throws(() => former(petit), /moins cher/, petit);
  for (const petit of ["sans-prix", "ferme"]) assert.throws(() => former(petit), /n'est pas servi/, petit);
});

test("plafond d'une équipe : il paie quatre réponses pleines du plus gourmand des deux, et une entrée ne peut que l'abaisser", () => {
  assert.deepEqual([plafondDe(choisir(EQUIPE), ""), plafondDe(choisir(EQUIPE), "0.5")], [2, 0.5]);
  for (const montant of ["2.01", "0", "x"]) assert.throws(() => plafondDe(choisir(EQUIPE), montant), /plafond refusé/, montant);
  // Ici c'est le petit qui demande le plus : 100 000 jetons à 5 $ le million, quatre fois.
  assert.equal(plafondDe(former("bavard"), "2"), 2);
  assert.throws(() => plafondDe(former("bavard"), "1.99"), /plafond trop bas : Modèle bavard demande 2 \$ au moins/);
  // Celui de choix.json aussi, sans rien saisir.
  assert.throws(() => plafondDe(former("bavard", { plafondDollars: 1.5 }), ""), /plafond trop bas/);
});

test("passerelle : les deux modèles servis, un seul plafond, et la fausse équipe jamais devant un vrai fournisseur", () => {
  const { modele, petit } = choisir(EQUIPE);
  for (const nom of [EQUIPE, FAUSSE]) {
    const lue = passerelle.preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: nom, KUA_AMONT_ANTHROPIC: LOCAL, ...plafonner(2) }, CLE);
    assert.deepEqual([lue.table, lue.reglages.plafonds.global, lue.reglages.plafonds.compte], [[modele, petit], 2e9, 2e9], nom);
    assert.throws(() => passerelle.preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: nom, KUA_AMONT_ANTHROPIC: LOCAL, ...plafonner(2.01) }, CLE), /KUA_PLAFOND/, nom);
  }
  assert.throws(() => passerelle.preparerReglages({ ...REGLAGES, KUA_BANC_MODELE: FAUSSE, KUA_VRAI_MODELE: "oui" }, CLE), /jamais avec le faux/);
});

test("passerelle : ce que dépense l'un ne reste pas à l'autre", async () => {
  const { modele, petit } = choisir(EQUIPE);
  const magasin = passerelle.magasinDuLancement([]);
  const reserver = ({ id }, montant) => magasin.reserver({ compte: "a", emploi: "agent", jour: "2027-05-04", fournisseur: "anthropic", modele: id, montant, estimation: 1, plafonds: { compte: 500, global: 500 }, simultanees: 9, instant: 0, echeance: 1 });
  assert.equal((await reserver(modele, 300)).accordee, true);
  assert.deepEqual(await reserver(petit, 201), { accordee: false, motif: "global" });
  assert.equal((await reserver(petit, 200)).accordee, true);
});

test("programme : la fausse équipe annonce les deux modèles et n'en sert pas un troisième", async () => {
  const { modele, petit } = choisir(FAUSSE);
  await avecPasserelle(async ({ adresse }) => {
    const jeton = await obtenirJeton({ adressePublique: adresse, secretAdmin: REGLAGES.KUA_SECRET_ADMIN, codes: [] }, "essai@exemple.test");
    const { modeles } = await (await fetch(`${adresse}/v1/modeles`, { headers: { authorization: `Bearer ${jeton}` } })).json();
    assert.deepEqual(modeles.map((annonce) => annonce.modele), [modele.id, petit.id]);
    const demander = async (model) => (await fetch(`${adresse}/v1/anthropic/messages`, {
      method: "POST", headers: { "x-api-key": jeton, "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 100, stream: true, messages: [{ role: "user", content: "x" }] }),
    })).status;
    assert.deepEqual([await demander(modele.id), await demander(petit.id), await demander(choisir("opus").modele.id)], [200, 200, 400]);
  }, { ...REGLAGES, KUA_BANC_MODELE: FAUSSE, ...plafonner(2) });
});

test("lancement : la fausse équipe joue aussi le contrôle de la clé ; la vraie, seulement ce qu'on demande", () => {
  const lancer = (...args) => spawnSync(process.execPath, [join(OUTILS, "lancement.mjs"), ...args], { encoding: "utf8" });
  const lire = (nom, plafond) => { const { status, stdout } = lancer(nom, plafond, "bug"); return [status, ...stdout.split("\n").slice(0, 2)]; };
  assert.deepEqual(lire(FAUSSE, ""), [0, "plafond=2", "taches=controle,bug"]);
  assert.deepEqual(lire(EQUIPE, "1.5"), [0, "plafond=1.5", "taches=bug"]);
  assert.equal(lire(EQUIPE, "3")[0], 1);
});

test("lanceur : la fausse équipe démarre comme le faux, avec une clé factice et sans vrai fournisseur", () => {
  const [avant, reste] = readFileSync(join(OUTILS, "demarrer-passerelle.sh"), "utf8").split("\n  faux | faux-equipe)\n");
  assert.ok(reste && avant, "un seul cas pour les deux");
  const cas = reste.split(";;")[0];
  assert.match(cas, /^ +CLE="sk-""ant-factice-/m);
  assert.doesNotMatch(cas, /KUA_VRAI_MODELE|cat \)/);
});

/** L'environnement de Kua pour ce choix, et ce qui a été écrit dans son dossier de réglages. */
function regler(choix) {
  const racine = mkdtempSync(join(tmpdir(), "kua-equipe-"));
  try {
    const env = jouer.environnementDe({ racine, adressePublique: LOCAL }, choix);
    const dossier = join(env.XDG_CONFIG_HOME, "kua");
    return { dossier: existsSync(dossier), reglages: existsSync(join(dossier, "kilo.jsonc")) ? JSON.parse(readFileSync(join(dossier, "kilo.jsonc"), "utf8")) : null };
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
}

test("réglages de Kua : le petit exécute, les titres restent au grand ; les identifiants suivent la table", () => {
  const { instructions, ...modeles } = regler(choisir(EQUIPE)).reglages;
  assert.deepEqual(modeles, { subagent_model: "kua/anthropic/claude-haiku-5-5", small_model: "kua/anthropic/claude-sonnet-5-6" });
  const inventes = regler(former("petit")).reglages;
  assert.deepEqual([inventes.subagent_model, inventes.small_model], ["kua/anthropic/petit", "kua/anthropic/grand"]);
  assert.equal(instructions.length, 1);
});

test("réglages de Kua : la consigne vaut pour les deux modèles, et nomme le sous-agent qui sait écrire", () => {
  const [chemin] = regler(choisir(FAUSSE)).reglages.instructions;
  assert.ok(isAbsolute(chemin));
  const consigne = readFileSync(chemin, "utf8");
  assert.match(consigne, /^Si tu as l'outil `task`/);
  assert.match(consigne, /`general`/);
  assert.ok(consigne.length < 1_200, `${consigne.length} signes`);
});

test("réglages de Kua : sans équipe, rien n'est écrit", () => {
  for (const nom of ["faux", "haiku", "sonnet"]) assert.deepEqual(regler(choisir(nom)), { dossier: false, reglages: null }, nom);
});
