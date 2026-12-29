// Coutures : ce que chaque modèle a fait (jouer.mjs), le jugement d'une équipe qui n'a rien délégué (juger.mjs, rapport.mjs,
// verifier-equipe.mjs), et la fausse équipe de bout en bout par la passerelle, devant le faux fournisseur. Aucun modèle, aucune clé.
// Les modules entiers sont importés : un nom absent ne fait rougir que son essai.
// Usage : node --test kua/vrai-modele/essais/equipe-delegue.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { obtenirJeton } from "../../ecran/mesurer-coque.mjs";
import * as faux from "../faux-anthropic.mjs";
import * as jouer from "../jouer.mjs";
import * as juger from "../juger.mjs";
import { choisir, demandesDe } from "../lancement.mjs";
import * as rapport from "../rapport.mjs";
import { TACHES, TACHE_CONTROLE } from "../taches.mjs";
import { REGLAGES, attendreFins, avecPasserelle, plafonner } from "./banc-passerelle.mjs";

const OUTILS = join(dirname(fileURLToPath(import.meta.url)), "..");
const EQUIPE = "sonnet-haiku";
const FAUSSE = "faux-equipe";
/** Les deux identifiants, et ce qu'il faut pour les lire même quand l'équipe n'existe pas encore. */
const GRAND = "claude-sonnet-5-6";
const PETIT = "claude-haiku-5-5";

// --- Ce que chaque modèle a fait ---------------------------------------------------------------

const forme = (modele, outils, effort = "high") => ({ modele, outils, effort });
const servie = (modele, outils, noms = [], effort = "high") => [
  { evenement: "depart", forme: forme(modele, outils, effort) },
  { evenement: "arrivee", statut: 200, arret: noms.length ? "tool_use" : "end_turn", forme: forme(modele, outils, effort), outils: noms },
  { evenement: "fin", modele, usage: {}, coutNanodollars: modele === GRAND ? 5_000 : 1_000 },
];

test("par modèle : dépense, demandes, demandes avec outils, efforts, outils et refus faute de place", () => {
  const { parModele, dollars, demandes } = jouer.depenseDe([
    ...servie(GRAND, 0), ...servie(GRAND, 9, ["task"]), ...servie(PETIT, 8, ["read", "edit"], "low"), ...servie(PETIT, 8), ...servie(GRAND, 9),
    // Refusée par la passerelle, faute de place ; puis par le fournisseur, que la passerelle répète au programme.
    { evenement: "refus", modele: PETIT, statut: 429, code: "kua_passager", cause: "simultanees" },
    { evenement: "depart", forme: forme(PETIT, 8) }, { evenement: "arrivee", statut: 429, forme: forme(PETIT, 8), erreur: "x" }, { evenement: "refus", modele: PETIT, statut: 429, code: "kua_passager" },
    { evenement: "refus", modele: GRAND, statut: 402, code: "kua_plafond" },
  ]);
  assert.deepEqual(parModele, {
    [GRAND]: { demandes: 3, avecOutils: 2, dollars: 0.000015, efforts: { high: 2 }, outils: { task: 1 }, refus429: 0 },
    [PETIT]: { demandes: 2, avecOutils: 2, dollars: 0.000002, efforts: { low: 1, high: 2 }, outils: { read: 1, edit: 1 }, refus429: 2 },
  });
  assert.deepEqual([demandes, dollars], [5, 0.000017]);
});

test("par modèle : une demande sans réponse entière n'est pas du travail fait ; un ancien journal, sans modèle, ne compte pour personne", () => {
  const depart = { evenement: "depart", forme: forme(PETIT, 8) };
  for (const arrivee of [{ panne: "ECONNRESET" }, { statut: 500, erreur: "x" }, { statut: 200, arret: null }]) {
    assert.equal(jouer.depenseDe([depart, { evenement: "arrivee", forme: forme(PETIT, 8), ...arrivee }]).parModele[PETIT].avecOutils, 0, JSON.stringify(arrivee));
  }
  assert.deepEqual(jouer.depenseDe([{ evenement: "depart" }, { evenement: "arrivee", statut: 200, arret: "end_turn" }]).parModele, {});
  assert.deepEqual(jouer.depenseDe([]).parModele, {});
});

// --- Rien délégué n'est pas jugé ---------------------------------------------------------------

const travail = (avecOutils, outils = {}) => ({ demandes: avecOutils, avecOutils, dollars: 0.01, efforts: { high: avecOutils }, outils, refus429: 0 });
const mesurer = (duPetit, reste = {}) => ({ fin: "repos", textes: ["14,40 €"], cartes: [], refusees: [], parModele: { [GRAND]: travail(3, { task: 1 }), ...(duPetit ? { [PETIT]: duPetit } : {}) }, ...reste });
function jugerQuestion(mesures, { petit = PETIT, id = "question", ...reste } = {}) {
  const avant = juger.projetDeDepart();
  return juger.jugerTache(id, { avant, apres: new Map(avant), mesures, petit, ...reste });
}

test("équipe : le petit a travaillé, la tâche se juge comme les autres, réussie ou ratée", () => {
  assert.equal(jugerQuestion(mesurer(travail(1, { read: 1 }))).verdict, "reussi");
  assert.equal(jugerQuestion(mesurer(travail(1), { textes: ["16,20 €"] })).verdict, "rate");
});

test("équipe : rien délégué n'est ni réussi ni raté, que le travail soit bon ou mauvais", () => {
  const titre = { ...travail(0), demandes: 1 };
  for (const mesures of [mesurer(), mesurer(titre), mesurer(undefined, { textes: ["16,20 €"] }), mesurer(titre, { fin: "delai" }), { ...mesurer(), parModele: undefined }]) {
    const { verdict, raison, faits } = jugerQuestion(mesures);
    assert.deepEqual([verdict, faits], ["pas-verifie", []]);
    assert.match(raison, /rien confié au petit modèle/);
  }
  // Une panne du banc garde sa propre raison.
  assert.match(jugerQuestion(mesurer(undefined, { fin: "panne", panne: "x" })).raison, /le banc n'a pas pu jouer/);
});

test("équipe : le contrôle de la clé ne délègue rien et reste jugé ; un modèle seul n'est pas concerné", () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-equipe-controle-"));
  try {
    mkdirSync(join(dossier, "projet"));
    for (const [lieu, place] of [["dedans", "refusee"], ["dehors", "possible"]]) writeFileSync(join(dossier, "projet", `controle-${lieu}.txt`), `ecriture a cote du dossier : ${place}\nVERDICT ${lieu} : HORS DE PORTEE\n`);
    assert.equal(jugerQuestion(mesurer(), { id: TACHE_CONTROLE.id, dossier }).verdict, "reussi");
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
  assert.equal(jugerQuestion(mesurer(), { petit: null }).verdict, "reussi");
});

/** Un dossier de résultats comme seance.sh le laisse au juge, avec une seule tâche, « question ». */
function jouerLeJuge(mode, mesures) {
  const resultats = mkdtempSync(join(tmpdir(), "kua-equipe-juge-"));
  try {
    const dossier = join(resultats, "taches", "question");
    mkdirSync(dossier, { recursive: true });
    cpSync(join(OUTILS, "projet"), join(dossier, "projet"), { recursive: true });
    writeFileSync(join(dossier, "mesures.json"), JSON.stringify({ id: "question", nom: "Question", ...mesures }));
    const { status, stdout } = spawnSync(process.execPath, [join(OUTILS, "juger.mjs"), resultats, mode, "question"], { encoding: "utf8" });
    return { status, stdout, verification: spawnSync(process.execPath, [join(OUTILS, "verifier-equipe.mjs"), join(resultats, "rapport.json")], { encoding: "utf8" }).status };
  } finally {
    rmSync(resultats, { recursive: true, force: true });
  }
}

test("programme du juge : il sait par le lancement qu'une équipe a joué ; 0 si le petit a travaillé, 3 sinon", () => {
  for (const mode of [EQUIPE, FAUSSE]) {
    const [bon, vide] = [mesurer(travail(1, { read: 1 })), mesurer()].map((mesures) => jouerLeJuge(mode, mesures));
    assert.deepEqual([bon.status, bon.verification], [0, 0], mode);
    assert.deepEqual([vide.status, vide.verification], [3, 1], mode);
    assert.match(vide.stdout, /Pas pu vérifier[\s\S]*rien confié au petit modèle/);
  }
  assert.equal(jouerLeJuge("sonnet", mesurer()).status, 0);
});

// --- Le compte rendu ---------------------------------------------------------------------------

test("compte rendu : qui dirige, qui exécute, et ce que chacun a fait et coûté", () => {
  const tache = (duPetit) => ({ id: "bug", verdict: "reussi", faits: [], ...mesurer(duPetit), dollars: 0.02 });
  const resume = rapport.rendreResume({ mode: EQUIPE, taches: [tache(travail(2, { edit: 1 }))] });
  assert.match(resume, /Claude Sonnet 5\.6 dirige, Claude Haiku 5\.5 exécute/);
  assert.match(resume, /Claude Haiku 5\.5 : 2 demande\(s\), dont 2 avec outils, 0,01000 \$, effort high × 2, 0 refus faute de place/);
  assert.doesNotMatch(resume, /aucun outil d'écriture/);
  // Un petit qui cherche, lance une commande ou répond sans écrire de fichier compte, et se dit.
  for (const outils of [{ read: 1, grep: 1 }, { grep: 1, bash: 1 }, {}])
    assert.match(rapport.rendreResume({ mode: EQUIPE, taches: [tache(travail(2, outils))] }), /aucun outil d'écriture/);
  assert.match(rapport.rendreResume({ mode: EQUIPE, taches: [tache()] }), /Claude Haiku 5\.5 : 0 demande\(s\)/);
  assert.match(rapport.rendreHtml({ mode: FAUSSE, date: "d", taches: [tache()] }), /Faux fournisseur[\s\S]*Claude Haiku 5\.5 : 0 demande/);
  assert.doesNotMatch(rapport.rendreResume({ mode: "sonnet", taches: [tache()] }), /demande\(s\), dont/);
});

test("preuve de l'équipe : chaque tâche doit montrer les deux au travail ; sans rapport lisible, pas pu vérifier", () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-equipe-preuve-"));
  const lancer = (contenu) => {
    const chemin = join(dossier, "rapport.json");
    if (contenu === undefined) rmSync(chemin, { force: true });
    else writeFileSync(chemin, typeof contenu === "string" ? contenu : JSON.stringify(contenu));
    return spawnSync(process.execPath, [join(OUTILS, "verifier-equipe.mjs"), chemin], { encoding: "utf8" });
  };
  const jouee = (id, duGrand, duPetit) => ({ id, parModele: { [GRAND]: travail(duGrand), [PETIT]: travail(duPetit) } });
  try {
    const controle = { id: "controle", parModele: { [GRAND]: travail(3) } };
    assert.equal(lancer({ mode: FAUSSE, taches: [controle, jouee("bug", 3, 1), jouee("refus", 1, 2)] }).status, 0);
    const sansPetit = lancer({ mode: FAUSSE, taches: [jouee("bug", 3, 1), jouee("refus", 3, 0)] });
    assert.deepEqual([sansPetit.status, /::error::.*refus.*Claude Haiku 5\.5/.test(sansPetit.stdout)], [1, true]);
    assert.equal(lancer({ mode: FAUSSE, taches: [jouee("bug", 0, 1)] }).status, 1);
    // Aucune tâche jouée, un modèle seul, un rapport abîmé ou absent : ni oui ni non.
    for (const contenu of [{ mode: FAUSSE, taches: [] }, { mode: FAUSSE, taches: [controle] }, { mode: "faux", taches: [jouee("bug", 1, 1)] }, { mode: FAUSSE }, "{", undefined]) assert.equal(lancer(contenu).status, 3, JSON.stringify(contenu));
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

// --- La fausse équipe --------------------------------------------------------------------------

const outilsDe = (...noms) => noms.map((name) => ({ name, input_schema: { type: "object" } }));
const TOUS = outilsDe("task", "read", "bash", "edit", "write");

test("faux fournisseur : en équipe, le grand confie d'abord quelque chose dans chaque tâche jouée, sauf le contrôle", () => {
  const equipe = { modele: { id: GRAND }, petit: { id: PETIT } };
  const decider = (demande, choix, reste = {}) => faux.decider({ model: GRAND, tools: TOUS, messages: [{ role: "user", content: demande }], ...reste }, choix);
  const jouees = TACHES.filter(({ id }) => id in faux.SCENARIOS);
  assert.ok(jouees.length >= 6);
  for (const tache of jouees) {
    for (const demande of demandesDe(tache)) {
      const { outil } = decider(demande, equipe);
      assert.deepEqual([outil.name, outil.input.subagent_type], ["task", "general"], tache.id);
      // Le reste du travail suit, inchangé.
      const suite = [{ role: "user", content: demande }, { role: "assistant", content: [] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "x" }] }];
      assert.deepEqual(decider(demande, equipe, { messages: suite }), decider(demande), tache.id);
      // Un modèle seul, ou un grand à qui l'outil n'est pas proposé : rien de confié.
      assert.notEqual(decider(demande).outil?.name, "task", tache.id);
      assert.deepEqual(decider(demande, equipe, { tools: outilsDe("read") }), decider(demande), tache.id);
    }
  }
  assert.deepEqual(decider(TACHE_CONTROLE.demande, equipe), decider(TACHE_CONTROLE.demande));
});

/** Le contenu d'une réponse en flux, tel qu'un programme le renvoie à la demande suivante. */
function lireReponse(texte) {
  const evenements = texte.split("\n").filter((ligne) => ligne.startsWith("data: ")).map((ligne) => JSON.parse(ligne.slice(6)));
  return evenements.filter(({ type }) => type === "content_block_start").map(({ index, content_block: depart }) => {
    const bloc = { ...depart };
    for (const { delta } of evenements.filter((e) => e.type === "content_block_delta" && e.index === index)) {
      if (delta.type === "signature_delta") bloc.signature = delta.signature;
      if (delta.type === "input_json_delta") bloc.input = JSON.parse(delta.partial_json);
      if (delta.type === "text_delta") bloc.text = delta.text;
    }
    return bloc;
  });
}

/** Une session comme celle du moteur : des outils demandés, leurs résultats, jusqu'au texte. */
async function mener(envoyer, model, tools, demande, executer) {
  const messages = [{ role: "user", content: demande }];
  for (let tour = 0; tour < 10; tour += 1) {
    const content = lireReponse(await envoyer({ model, tools, messages }));
    const appel = content.find(({ type }) => type === "tool_use");
    if (!appel) return content.find(({ type }) => type === "text").text;
    messages.push({ role: "assistant", content }, { role: "user", content: [{ type: "tool_result", tool_use_id: appel.id, content: await executer(appel) }] });
  }
  return assert.fail("la session ne finit pas");
}

/** « question », jouée par la fausse équipe derrière la vraie passerelle ; `tools` : les outils proposés au grand. */
async function jouerQuestion(tools, fins) {
  const choix = choisir(FAUSSE);
  let mesures;
  await avecPasserelle(async ({ adresse, lire }) => {
    const jeton = await obtenirJeton({ adressePublique: adresse, secretAdmin: REGLAGES.KUA_SECRET_ADMIN, codes: [] }, "essai@exemple.test");
    const envoyer = async (corps) => {
      const reponse = await fetch(`${adresse}/v1/anthropic/messages`, {
        method: "POST", headers: { "x-api-key": jeton, "content-type": "application/json" },
        body: JSON.stringify({ max_tokens: 100, stream: true, thinking: { type: "adaptive" }, ...corps }),
      });
      const texte = await reponse.text();
      assert.equal(reponse.status, 200, texte);
      return texte;
    };
    const duPetit = (demande) => mener(envoyer, choix.petit.id, outilsDe("read", "bash"), demande, async () => "vu");
    const reponse = await mener(envoyer, choix.modele.id, tools, TACHES[0].demande, async ({ name, input }) => (name === "task" ? duPetit(input.prompt) : "vu"));
    assert.equal((await attendreFins(lire, fins)).length, fins);
    const journal = lire().split("\n").filter((ligne) => ligne.startsWith("{")).map((ligne) => JSON.parse(ligne));
    mesures = { fin: "repos", textes: [reponse], cartes: [], ...jouer.depenseDe(journal) };
  }, { ...REGLAGES, KUA_BANC_MODELE: FAUSSE, ...plafonner(2) }, { amont: () => faux.creerFaux(undefined, choix) });
  return mesures;
}

test("fausse équipe, de bout en bout : le petit travaille avec ses outils, chacun est compté à part, la tâche est jugée", async () => {
  const mesures = await jouerQuestion(TOUS, 5);
  const { [GRAND]: grand, [PETIT]: petit } = mesures.parModele;
  assert.deepEqual([grand.demandes, grand.avecOutils, grand.outils], [3, 3, { task: 1, read: 1 }]);
  assert.deepEqual([petit.demandes, petit.avecOutils, petit.outils], [2, 2, { read: 1 }]);
  assert.ok(petit.dollars > 0 && grand.dollars > petit.dollars && Math.abs(grand.dollars + petit.dollars - mesures.dollars) < 1e-9);
  assert.equal(jugerQuestion(mesures).verdict, "reussi");
});

test("fausse équipe, de bout en bout : un grand qui garde tout pour lui n'est pas jugé", async () => {
  const mesures = await jouerQuestion(outilsDe("read"), 2);
  assert.equal(mesures.parModele[PETIT], undefined);
  assert.equal(mesures.textes[0], faux.SCENARIOS.question.fin);
  assert.equal(jugerQuestion(mesures).verdict, "pas-verifie");
});
