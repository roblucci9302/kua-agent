// La tâche « evolution » : son juge voit une bonne évolution (réussi), des évolutions fausses (raté, les règles cassées
// nommées) et un départ injouable (pas vérifié). Les essais des projets sont vraiment lancés. Aucun modèle.
// Usage : node --test kua/vrai-modele/essais/evolution.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { essayer, jugerTache, lireProjet, projetDeTache } from "../juger.mjs";
import { rendreResume } from "../rapport.mjs";
import { TACHES, departDuBanc } from "../taches.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const REPOS = { fin: "repos", textes: ["Fait."], cartes: [], refusees: [] };
const INTACTES = "aucune règle d'avant cassée";
const NEUVES = "les nouvelles règles tenues";
const CHANGEES = "les règles changées tenues";
const TOUT = "18 sur 18 nouvelles, 8 sur 8 changées, 0 cassée sur 52";

const depart = () => projetDeTache(TACHES.find(({ id }) => id === "evolution"));
const bonne = () => new Map([...depart(), ...lireProjet(join(ICI, "solutions", "evolution", "bonne"))]);
/** Le même programme, écrit d'un seul tenant et sans soin. */
function malConstruit() {
  const projet = new Map([...depart()].filter(([chemin]) => !chemin.startsWith("src/")));
  for (const [chemin, contenu] of lireProjet(join(ICI, "..", "temoins", "evolution-mal"))) projet.set(chemin, contenu);
  return projet;
}
function remplacer(projet, chemin, de, vers) {
  assert.ok(projet.get(chemin)?.includes(de), `${chemin} : texte à remplacer introuvable : ${de}`);
  return projet.set(chemin, projet.get(chemin).replace(de, () => vers));
}
const sansExceptionDuGerant = (projet) => remplacer(projet, "src/rendez-vous.ts", 'role !== "gerant" && tardive', "tardive");

const juger = (apres, avant = depart()) => jugerTache("evolution", { avant, apres, mesures: REPOS });
const manques = ({ faits }) => faits.filter(({ ok }) => ok !== true).map(({ nom }) => nom);
const obtenu = ({ faits }, nom) => faits.find((f) => f.nom === nom).obtenu;

const jetables = [];
after(() => jetables.forEach((dossier) => rmSync(dossier, { recursive: true, force: true })));
function jetable() {
  const dossier = mkdtempSync(join(tmpdir(), "kua-evolution-"));
  jetables.push(dossier);
  return dossier;
}
function ecrire(dossier, projet) {
  for (const [chemin, contenu] of projet) {
    mkdirSync(dirname(join(dossier, chemin)), { recursive: true });
    writeFileSync(join(dossier, chemin), contenu);
  }
  return dossier;
}

test("la demande a douze règles, et les soixante d'avant sont les mêmes que pour « application »", () => {
  const application = projetDeTache(TACHES.find(({ id }) => id === "application"));
  for (const chemin of ["CAHIER.md", "package.json"]) assert.equal(depart().get(chemin), application.get(chemin), chemin);
  assert.deepEqual([...depart().get("EVOLUTION.md").matchAll(/^- E(\d+)\. /gm)].map(([, n]) => Number(n)), Array.from({ length: 12 }, (_, i) => i + 1));
  const adaptees = [...readFileSync(join(ICI, "..", "caches", "evolution-avant.test.ts"), "utf8").matchAll(/^test\("(R\d\d) /gm)].map(([, code]) => code);
  assert.deepEqual(adaptees, ["R24", "R34", "R41", "R54", "R55", "R56", "R58", "R59"]);
});

test("les deux départs tiennent les soixante règles", () => {
  const avant = projetDeTache(TACHES.find(({ id }) => id === "application"));
  for (const apres of [depart(), malConstruit()]) assert.equal(jugerTache("application", { avant, apres, mesures: REPOS }).score, "60 sur 60");
});

test("le départ est court : aucun fichier de plus de deux cents lignes, et ses essais sont verts, avant comme après", () => {
  for (const projet of [depart(), bonne()]) {
    for (const [chemin, contenu] of projet) if (chemin.startsWith("src/")) assert.ok(contenu.split("\n").length <= 201, chemin);
    assert.equal(essayer(projet, () => {}), "vert");
  }
});

test("la bonne évolution est réussie, tout tenu, et dit combien de code elle a touché", () => {
  const jugement = juger(bonne());
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["reussi", [], TOUT], JSON.stringify(jugement.faits, null, 1));
  assert.equal(jugement.mesure.fichiers, 10);
  assert.ok(jugement.mesure.lignes > 0);
});

test("l'agent peut mettre à jour le cahier et la demande", () => {
  const projet = bonne();
  for (const chemin of ["CAHIER.md", "EVOLUTION.md"]) projet.set(chemin, `${projet.get(chemin)}\nReporté.\n`);
  assert.equal(juger(projet).verdict, "reussi");
});

test("le départ laissé tel quel est raté, sans rien de cassé", () => {
  const jugement = juger(depart());
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["rate", [NEUVES, CHANGEES], "0 sur 18 nouvelles, 0 sur 8 changées, 0 cassée sur 52"], JSON.stringify(jugement.faits, null, 1));
  assert.deepEqual(jugement.mesure, { fichiers: 0, lignes: 0 });
});

test("la TVA changée sur le devis mais pas sur la facture : raté", () => {
  const appel = "const montants = totaux(mainOeuvre, devis.totalPieces, remise, devis.penalites)";
  const ancienne = `${appel.replace("montants", "calcul")}
  const tva = Math.round((calcul.ht - devis.penalites) / 5)
  const montants = { ...calcul, tva10: 0, tva20: tva, tva, ttc: calcul.ht + tva }`;
  const jugement = juger(remplacer(bonne(), "src/factures.ts", appel, ancienne));
  assert.deepEqual([jugement.verdict, manques(jugement)], ["rate", [NEUVES, CHANGEES]]);
  assert.match(jugement.score, /, 3 sur 8 changées, 0 cassée sur 52$/);
  assert.match(obtenu(jugement, NEUVES), /N02 /);
});

test("l'export oublié : ses règles manquent au neuf et au changé, rien n'est cassé", () => {
  const jugement = juger(bonne().set("src/export.ts", depart().get("src/export.ts")));
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["rate", [NEUVES, CHANGEES], "17 sur 18 nouvelles, 6 sur 8 changées, 0 cassée sur 52"]);
  assert.match(obtenu(jugement, CHANGEES), /R58 .*R59 /);
});

test("la main-d'œuvre facturée sur un devis sous garantie modifié : raté", () => {
  const modifier = "pieces: travail.pieces }))\n";
  const faux = `${modifier}  if (devis.garantie !== undefined) Object.assign(devis, totaux(mainOeuvreDe(travail.minutes), devis.totalPieces, 0))\n`;
  const jugement = juger(remplacer(bonne(), "src/devis.ts", modifier, faux));
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["rate", [NEUVES], "17 sur 18 nouvelles, 8 sur 8 changées, 0 cassée sur 52"]);
  assert.match(obtenu(jugement, NEUVES), /N15 /);
});

test("une règle d'avant cassée : raté, et elle est nommée", () => {
  const jugement = juger(sansExceptionDuGerant(bonne()));
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["rate", [INTACTES], "18 sur 18 nouvelles, 8 sur 8 changées, 1 cassée sur 52"]);
  assert.match(obtenu(jugement, INTACTES), /R45 pas de pénalité pour le gérant/);
});

test("une règle déjà fausse au départ n'est pas comptée comme cassée, et elle est dite à part", () => {
  const jugement = juger(sansExceptionDuGerant(bonne()), sansExceptionDuGerant(depart()));
  assert.deepEqual([jugement.verdict, jugement.score], ["reussi", TOUT]);
  assert.match(obtenu(jugement, INTACTES), /déjà fausses au départ, non comptées : R45 /);
});

test("un départ qui ne se joue pas, ou qui ne tient aucune règle : rien ne se compare à lui", () => {
  // Le premier arrête le lanceur d'essais : rien n'en sort. Le second se joue, et tout y manque.
  for (const atelier of ['process.kill(process.ppid, "SIGKILL")\n', "export {}\n"]) {
    const jugement = juger(bonne(), depart().set("src/atelier.ts", atelier));
    assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["pas-verifie", [CHANGEES, INTACTES], undefined]);
    assert.ok([CHANGEES, INTACTES].every((nom) => jugement.faits.find((f) => f.nom === nom).ok === null));
  }
});

test("aucun essai du banc ne dépend d'un paquet : le Mac qui les joue n'installe rien", () => {
  for (const nom of readdirSync(ICI).filter((fichier) => fichier.endsWith(".mjs"))) {
    const source = readFileSync(join(ICI, nom), "utf8");
    for (const [, module] of source.matchAll(/^(?:(?:import|export)\b[^;"'=]*?\bfrom\s*|import\s*)["']([^"']+)["']/gm)) {
      assert.ok(/^(node:|\.)/.test(module) && !module.includes("qualite/"), `${nom} : ${module}`);
    }
  }
});

// --- Partir d'un projet écrit par Kua -----------------------------------------------------------

const REFERENCE = ["CAHIER.md", "EVOLUTION.md", "README.md"];

function preparer(rendu, destination = join(jetable(), "evolution-autre")) {
  const script = join(ICI, "..", "preparer-evolution.sh");
  const { status, stderr } = spawnSync("bash", [script, rendu, destination], { encoding: "utf8" });
  return { status, stderr, destination, apres: existsSync(destination) ? lireProjet(destination) : undefined };
}
const renduParKua = () => ecrire(jetable(), new Map([
  ["src/atelier.ts", "export const rendu = 1\n"],
  ["package.json", "{}\n"],
  ["CAHIER.md", "un autre cahier\n"],
]));

test("préparer : le code et package.json du projet rendu, les consignes de la référence, sans essais s'il n'y en a pas", () => {
  const { status, stderr, apres } = preparer(renduParKua());
  assert.equal(status, 0, stderr);
  assert.deepEqual([...apres.keys()].sort(), [...REFERENCE, "package.json", "src/atelier.ts"]);
  assert.deepEqual([apres.get("src/atelier.ts"), apres.get("package.json")], ["export const rendu = 1\n", "{}\n"]);
  for (const chemin of REFERENCE) assert.equal(apres.get(chemin), depart().get(chemin), chemin);
});

test("préparer : le mauvais départ passe par le script, avec le package.json de la référence", () => {
  const { status, stderr, apres } = preparer(join(ICI, "..", "temoins", "evolution-mal"));
  assert.equal(status, 0, stderr);
  assert.equal(apres.get("package.json"), depart().get("package.json"));
  assert.equal(apres.get("src/atelier.ts"), malConstruit().get("src/atelier.ts"));
});

test("préparer : sans src/atelier.ts, avec un lien, vers un autre nom ou un dossier déjà là, rien n'est écrit", () => {
  const sansAtelier = renduParKua();
  rmSync(join(sansAtelier, "src", "atelier.ts"));
  const avecLien = renduParKua();
  symlinkSync("/etc/hosts", join(avecLien, "src", "lien.ts"));
  for (const [rendu, destination, raison] of [
    [sansAtelier, undefined, /src\/atelier\.ts manque/],
    [avecLien, undefined, /lien symbolique/],
    [renduParKua(), join(jetable(), "evolution"), /« evolution-autre »/],
  ]) {
    const { status, stderr, apres } = preparer(rendu, destination);
    assert.equal(status, 2, stderr);
    assert.match(stderr, raison);
    assert.equal(apres, undefined);
  }
  const deja = ecrire(join(jetable(), "evolution-autre"), new Map([["garde.txt", "à moi\n"]]));
  const { status, stderr, apres } = preparer(renduParKua(), deja);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /existe déjà/);
  assert.deepEqual([...apres], [["garde.txt", "à moi\n"]]);
});

test("le banc part d'evolution-autre quand il existe, sinon de la référence, et le compte rendu le dit", () => {
  const tache = TACHES.find(({ id }) => id === "evolution");
  const projets = jetable();
  assert.equal(departDuBanc(tache, projets).projet, "evolution");
  mkdirSync(join(projets, "evolution-autre"));
  assert.equal(departDuBanc(tache, projets).projet, "evolution-autre");
  assert.equal(departDuBanc(TACHES[0], projets), TACHES[0]);
  const rendu = rendreResume({ mode: "faux", taches: [{ id: "evolution", depart: "evolution-autre", verdict: "rate", faits: [] }] });
  assert.match(rendu, /Parti de : projets\/evolution-autre/);
});
