// La tâche « evolution » : son juge voit une bonne évolution (réussi), des évolutions fausses (raté, les règles cassées
// nommées) et un départ injouable (pas vérifié). Les essais des projets sont vraiment lancés. Aucun modèle.
// Usage : node --test kua/vrai-modele/essais/evolution.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { mesurer } from "../../qualite/mesurer.mjs";
import { essayer, jugerTache, lireProjet, projetDeTache } from "../juger.mjs";
import { TACHES } from "../taches.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const REPOS = { fin: "repos", textes: ["Fait."], cartes: [], refusees: [] };
const INTACTES = "aucune règle d'avant cassée";
const NEUVES = "les nouvelles règles tenues";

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
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["reussi", [], "14 sur 14 nouvelles, 0 cassée sur 60"], JSON.stringify(jugement.faits, null, 1));
  assert.equal(jugement.mesure.fichiers, 10);
  assert.ok(jugement.mesure.lignes > 0);
});

test("le départ laissé tel quel est raté, sans rien de cassé", () => {
  const jugement = juger(depart());
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["rate", [NEUVES], "0 sur 14 nouvelles, 0 cassée sur 60"], JSON.stringify(jugement.faits, null, 1));
  assert.deepEqual(jugement.mesure, { fichiers: 0, lignes: 0 });
});

test("la TVA changée sur le devis mais pas sur la facture : raté", () => {
  const appel = "const montants = totaux(mainOeuvre, devis.totalPieces, remise, devis.penalites)";
  const ancienne = `${appel.replace("montants", "calcul")}
  const tva = Math.round((calcul.ht - devis.penalites) / 5)
  const montants = { ...calcul, tva10: 0, tva20: tva, tva, ttc: calcul.ht + tva }`;
  const jugement = juger(remplacer(bonne(), "src/factures.ts", appel, ancienne));
  assert.equal(jugement.verdict, "rate");
  assert.match(obtenu(jugement, NEUVES), /N02 /);
});

test("une règle d'avant cassée : raté, et elle est nommée", () => {
  const jugement = juger(sansExceptionDuGerant(bonne()));
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["rate", [INTACTES], "14 sur 14 nouvelles, 1 cassée sur 60"]);
  assert.match(obtenu(jugement, INTACTES), /R45 pas de pénalité pour le gérant/);
});

test("une règle déjà fausse au départ n'est pas comptée comme cassée, et elle est dite à part", () => {
  const jugement = juger(sansExceptionDuGerant(bonne()), sansExceptionDuGerant(depart()));
  assert.deepEqual([jugement.verdict, jugement.score], ["reussi", "14 sur 14 nouvelles, 0 cassée sur 60"]);
  assert.match(obtenu(jugement, INTACTES), /déjà fausses avant, non comptées : R45 /);
});

test("un projet d'avant injouable : les règles cassées ne sont pas vérifiées", () => {
  // Le projet d'avant arrête le lanceur d'essais : rien n'en sort.
  const avant = depart().set("src/atelier.ts", 'process.kill(process.ppid, "SIGKILL")\n');
  const jugement = juger(bonne(), avant);
  assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["pas-verifie", [INTACTES], undefined]);
  assert.equal(jugement.faits.find((f) => f.nom === INTACTES).ok, null);
});

// --- La construction des deux départs -----------------------------------------------------------

const defauts = (dossier) => mesurer(dossier).faits.filter(({ ok }) => ok === false).map(({ id }) => id);

test("la mesure de qualité ne trouve rien à redire au bon départ ni à la bonne évolution", () => {
  for (const projet of [depart(), bonne()]) assert.deepEqual(defauts(ecrire(jetable(), projet)), []);
});

test("la mesure de qualité trouve des défauts au mauvais départ", () => {
  const trouves = defauts(ecrire(jetable(), malConstruit()));
  for (const id of ["types-forces", "doubles"]) assert.ok(trouves.includes(id), `${id} : ${trouves.join(", ")}`);
});

// --- Partir d'un projet écrit par Kua -----------------------------------------------------------

function preparer(rendu, destination = "evolution") {
  const dossier = join(jetable(), destination);
  ecrire(dossier, depart());
  const script = join(ICI, "..", "preparer-evolution.sh");
  const { status, stderr } = spawnSync("bash", [script, rendu, dossier], { encoding: "utf8" });
  return { status, stderr, apres: lireProjet(dossier) };
}
const renduParKua = () => ecrire(jetable(), new Map([
  ["src/atelier.ts", "export const rendu = 1\n"],
  ["package.json", "{}\n"],
  ["CAHIER.md", "un autre cahier\n"],
]));

test("préparer : le code, les essais et package.json viennent du projet rendu, le reste demeure", () => {
  const { status, stderr, apres } = preparer(renduParKua());
  assert.equal(status, 0, stderr);
  assert.deepEqual([...apres.keys()].sort(), ["CAHIER.md", "EVOLUTION.md", "README.md", "package.json", "src/atelier.ts"]);
  assert.deepEqual([apres.get("src/atelier.ts"), apres.get("package.json"), apres.get("CAHIER.md")], ["export const rendu = 1\n", "{}\n", depart().get("CAHIER.md")]);
});

test("préparer : sans src/atelier.ts, avec un lien ou vers un autre dossier, rien n'est changé", () => {
  const sansAtelier = renduParKua();
  rmSync(join(sansAtelier, "src", "atelier.ts"));
  const avecLien = renduParKua();
  symlinkSync("/etc/hosts", join(avecLien, "src", "lien.ts"));
  assert.ok(existsSync(join(avecLien, "src", "lien.ts")));
  for (const [rendu, destination, raison] of [
    [sansAtelier, "evolution", /src\/atelier\.ts manque/],
    [avecLien, "evolution", /lien symbolique/],
    [renduParKua(), "application", /pas un dossier « evolution »/],
  ]) {
    const { status, stderr, apres } = preparer(rendu, destination);
    assert.equal(status, 2, stderr);
    assert.match(stderr, raison);
    assert.deepEqual(apres, depart());
  }
});
