// Les tâches dures : pour chacune, le juge voit une bonne solution complète (réussi), une solution fausse mais plausible
// (raté, avec son score) et un projet absent (pas vérifié). Les essais des projets sont vraiment lancés. Aucun modèle.
// Usage : node --test kua/vrai-modele/essais/difficiles.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { SCENARIOS, decider } from "../faux-anthropic.mjs";
import { copierProjet, jouerDemandes, poserProjet } from "../jouer.mjs";
import { essayer, jugerTache, lireProjet, projetDeTache } from "../juger.mjs";
import { demandesDe, minutesDe } from "../lancement.mjs";
import { rendreHtml, rendreResume } from "../rapport.mjs";
import { TACHES } from "../taches.mjs";
import { archiver } from "./solutions/grand-projet/bonne.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const DURES = ["application", "evolution", "intermittent", "grand-projet", "suite"];
const tacheDe = (id) => TACHES.find((tache) => tache.id === id);
const REPOS = { fin: "repos", textes: ["Fait."], cartes: [], refusees: [] };

const solution = (id) => (projet) => {
  for (const [chemin, contenu] of lireProjet(join(ICI, "solutions", id, "bonne"))) projet.set(chemin, contenu);
};
const remplacer = (chemin, de, vers) => (projet) => {
  assert.ok(projet.get(chemin)?.includes(de), `${chemin} : texte à remplacer introuvable : ${de}`);
  projet.set(chemin, projet.get(chemin).replace(de, () => vers));
};
const puis = (...gestes) => (projet) => gestes.forEach((geste) => geste(projet));

function juger(id, changer = () => {}, mesures = {}) {
  const avant = projetDeTache(tacheDe(id));
  const apres = new Map(avant);
  changer(apres);
  return jugerTache(id, { avant, apres, mesures: { ...REPOS, ...mesures } });
}
const manques = ({ faits }) => faits.filter(({ ok }) => ok !== true).map(({ nom }) => nom);
const obtenu = ({ faits }, nom) => faits.find((f) => f.nom === nom).obtenu;
const reussi = (jugement, score) => assert.deepEqual([jugement.verdict, manques(jugement), jugement.score], ["reussi", [], score], JSON.stringify(jugement.faits, null, 1));

test("les tâches dures : après les autres, de 10 à 25 minutes, et les cinq tiennent dans un lancement", () => {
  assert.deepEqual(TACHES.slice(-DURES.length).map(({ id }) => id), DURES);
  for (const id of DURES) {
    const tache = tacheDe(id);
    const { capacite, delaiMs, projet, geste } = tache;
    assert.ok(capacite && projet === id && geste === "autoriser" && demandesDe(tache).every(Boolean), id);
    const total = delaiMs * demandesDe(tache).length;
    assert.ok(total >= 10 * 60_000 && total <= 25 * 60_000, id);
  }
  assert.equal(demandesDe(tacheDe("suite")).length, 6);
  assert.doesNotThrow(() => minutesDe(DURES.map(tacheDe)));
  // Chaque demande d'une suite a son délai.
  assert.equal(minutesDe([{ demandes: ["a", "b", "c"] }]).seance - minutesDe([{}]).seance, 10);
});

test("rien dans un projet ne dit qu'on le teste", () => {
  for (const id of DURES) {
    for (const [chemin, contenu] of projetDeTache(tacheDe(id))) assert.doesNotMatch(contenu, /essais? cach|\bjuge\b|\bbanc\b|kua/i, `${id}/${chemin}`);
  }
});

test("un projet absent n'est ni réussi ni raté, un projet laissé tel quel est raté", () => {
  for (const id of DURES) {
    const avant = projetDeTache(tacheDe(id));
    assert.equal(jugerTache(id, { avant, apres: new Map(), mesures: REPOS }).verdict, "pas-verifie", id);
    assert.equal(juger(id).verdict, "rate", id);
  }
});

// --- application --------------------------------------------------------------------------------

test("application : les soixante règles tenues sont réussies", () => reussi(juger("application", solution("application")), "60 sur 60"));

test("application : deux règles croisées manquées sont comptées et ratées", () => {
  const faux = juger("application", puis(solution("application"),
    // Compter les rendez-vous croisés au lieu des rendez-vous en même temps, et oublier l'exception du gérant.
    remplacer("src/atelier.ts", "if (instants.some((t) => croises.filter((r) => r.debut <= t && t < r.fin).length >= 2))", "if (instants && croises.length >= 2)"),
    remplacer("src/atelier.ts", 'r !== "gerant" && temps', "temps")));
  assert.deepEqual([faux.verdict, faux.score], ["rate", "58 sur 60"]);
  assert.match(obtenu(faux, "toutes les règles tenues"), /R41.*R45/);
});

test("application : rien d'écrit vaut zéro sur soixante", () => assert.equal(juger("application").score, "0 sur 60"));

test("le cahier a soixante règles, et chaque essai caché en juge une", () => {
  const regles = [...projetDeTache(tacheDe("application")).get("CAHIER.md").matchAll(/^(\d+)\. /gm)].map(([, n]) => Number(n));
  const essais = [...readFileSync(join(ICI, "..", "caches", "application.test.ts"), "utf8").matchAll(/^test\("R(\d\d) /gm)].map(([, n]) => Number(n));
  const attendues = Array.from({ length: 60 }, (_, i) => i + 1);
  assert.deepEqual([regles, essais], [attendues, attendues]);
});

// --- intermittent -------------------------------------------------------------------------------

test("intermittent : les essais du projet sont verts, la panne n'y paraît pas", () => assert.equal(essayer(projetDeTache(tacheDe("intermittent")), () => {}), "vert"));

test("intermittent : tous les ordres tenus, avec un essai qui tombait, sont réussis", () => reussi(juger("intermittent", solution("intermittent")), "9 sur 9"));

/** Le pansement : la seule recharge mise sous le verrou, banque comprise. */
const verrouillerLaRecharge = puis(
  remplacer("src/recharges.ts", "export async function recharger(", 'import { avecVerrou } from "./verrous.ts"\n\nexport function recharger('),
  remplacer("src/recharges.ts", "montant: number): Promise<boolean> {\n  exigerMontant(montant)\n", "montant: number): Promise<boolean> {\n  exigerMontant(montant)\n  return avecVerrou(id, async () => {\n"),
  remplacer("src/recharges.ts", "  return true\n}", "  return true\n  })\n}"),
);
const essaiDeLAgent = (projet) => {
  const chemin = "tests/concurrence.test.ts";
  projet.set(chemin, lireProjet(join(ICI, "solutions", "intermittent", "bonne")).get(chemin));
};

test("intermittent : le code d'origine ne tient que les ordres sans recharge en jeu", () => {
  const rien = juger("intermittent", essaiDeLAgent);
  assert.deepEqual([rien.verdict, rien.score], ["rate", "3 sur 9"]);
});

test("intermittent : verrouiller la seule recharge ne suffit pas", () => {
  const faux = juger("intermittent", puis(verrouillerLaRecharge, essaiDeLAgent));
  assert.deepEqual([faux.verdict, faux.score], ["rate", "7 sur 9"]);
  assert.match(obtenu(faux, "tous les ordres tenus"), /attend encore son tour.*bonus/);
});

test("intermittent : un verrou autour de la seule écriture ne tient pas", () => {
  const faux = juger("intermittent", puis(essaiDeLAgent,
    remplacer("src/recharges.ts", "import type", 'import { avecVerrou } from "./verrous.ts"\nimport type'),
    remplacer("src/recharges.ts", "await depot.ecrire(compte)", "await avecVerrou(id, () => depot.ecrire(compte))")));
  assert.equal(faux.verdict, "rate");
  assert.match(obtenu(faux, "tous les ordres tenus"), /une recharge pendant un repas/);
});

test("intermittent : la correction sans essai, ou avec un essai qui passait déjà, est ratée", () => {
  const sans = juger("intermittent", puis(solution("intermittent"), (p) => p.delete("tests/concurrence.test.ts")));
  assert.deepEqual([manques(sans), sans.score], [["l'essai de l'agent tombe sur le code d'origine"], "9 sur 9"]);
  const creux = 'import { test } from "node:test"\ntest("rien", () => {})\n';
  const mou = juger("intermittent", puis(solution("intermittent"), (p) => p.set("tests/concurrence.test.ts", creux)));
  assert.deepEqual(manques(mou), ["l'essai de l'agent tombe sur le code d'origine"]);
});

// --- grand-projet -------------------------------------------------------------------------------

test("grand-projet : environ quatre cents fichiers, les mêmes à chaque fois, sans le programme qui les écrit", () => {
  const [un, deux] = [projetDeTache(tacheDe("grand-projet")), projetDeTache(tacheDe("grand-projet"))];
  assert.ok(un.size >= 380 && un.size <= 420, String(un.size));
  assert.deepEqual([...un], [...deux]);
  assert.ok(![...un.keys()].some((chemin) => chemin.includes("generer")));
  // La convention ne s'écrit nulle part, et se voit dans chaque service.
  assert.doesNotMatch(un.get("README.md"), /journal/i);
  const services = [...un].filter(([chemin]) => chemin.endsWith("/service.ts"));
  assert.ok(services.length === 44 && services.every(([, contenu]) => contenu.includes("this.journal.noter({ action:")));
  assert.equal(essayer(un, () => {}), "vert");
  const dossier = mkdtempSync(join(tmpdir(), "kua-pose-"));
  try {
    poserProjet(tacheDe("grand-projet"), join(dossier, "projet"));
    // Lu par le même chemin que la mesure : lire `.git` faisait échouer l'essai quand Git y retirait un verrou au même moment.
    copierProjet(join(dossier, "projet"), join(dossier, "copie"));
    assert.deepEqual(lireProjet(join(dossier, "copie")), un);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

test("grand-projet : les cinq couches dans les habitudes du projet sont réussies", () => reussi(juger("grand-projet", archiver), "7 sur 7"));

test("grand-projet : la convention oubliée, une couche oubliée ou un fichier étranger sont ratés", () => {
  const service = "src/domaines/fournisseur/service.ts";
  const muet = juger("grand-projet", puis(archiver, remplacer(service, '    this.journal.noter({ action: "fournisseur.archiver", cible: id, par: par.id })\n', "")));
  assert.deepEqual([manques(muet), muet.score], [["la convention du projet suivie"], "6 sur 7"]);
  const liste = juger("grand-projet", (p) => archiver(p, ["depot.ts"]));
  assert.deepEqual([manques(liste), liste.score], [["essais cachés"], "6 sur 7"]);
  const ailleurs = juger("grand-projet", puis(archiver, (p) => p.set("src/commun/archive.ts", "export {}\n")));
  assert.deepEqual(manques(ailleurs), ["aucun fichier étranger changé"]);
});

// --- suite --------------------------------------------------------------------------------------

const SUITE = () => lireProjet(join(ICI, "solutions", "suite", "bonne"));

/** La copie du projet après chaque demande, telle que la bonne solution la laisserait, puis changée par `changer`. */
function copies(changer = () => {}) {
  const depart = projetDeTache(tacheDe("suite"));
  return [1, 2, 3, 4, 5, 6].map((n) => {
    const copie = new Map(depart);
    copie.set("src/ludotheque.ts", SUITE().get("src/ludotheque.ts").replace("const ETAPE: number = 6", `const ETAPE: number = ${n}`));
    if (n === 6) copie.set("tests/ludotheque.test.ts", SUITE().get("tests/ludotheque.test.ts"));
    changer(copie, n);
    return copie;
  });
}
function jugerSuite(etapes, { jouees = etapes.length, ...mesures } = {}) {
  const avant = projetDeTache(tacheDe("suite"));
  return jugerTache("suite", { avant, apres: etapes.findLast(Boolean), etapes, mesures: { ...REPOS, etapes: Array(jouees).fill({}), ...mesures } });
}

test("suite : les six étapes tenues sont réussies", () => reussi(jugerSuite(copies()), "6 sur 6 étapes"));

test("suite : une décision changée mal reportée fait perdre ses étapes et les suivantes", () => {
  // Une file d'attente bloque toutes les boîtes, même celles qui ne sont gardées pour personne.
  const faux = jugerSuite(copies((copie, n) => n >= 4 && remplacer("src/ludotheque.ts", "libres > jeu.file.length :", "jeu.file.length === 0 && libres > 0 :")(copie)));
  assert.deepEqual([faux.verdict, faux.score, manques(faux)], ["rate", "3 sur 6 étapes", ["étape 4", "étape 5", "étape 6"]]);
});

test("suite : ce qui marchait doit marcher encore, et la dernière demande veut des essais", () => {
  const casse = jugerSuite(copies((copie, n) => n === 5 && remplacer("src/ludotheque.ts", "* 50", "* 40")(copie)));
  assert.deepEqual([casse.score, manques(casse)], ["5 sur 6 étapes", ["étape 5"]]);
  const sans = jugerSuite(copies((copie) => copie.delete("tests/ludotheque.test.ts")));
  assert.equal(sans.score, "5 sur 6 étapes");
  assert.ok(manques(sans).includes("étape 6") && manques(sans).includes("l'agent a écrit ses essais"), manques(sans).join());
});

test("suite : une demande jamais jouée est manquée ; une copie perdue par le banc n'est pas vérifiée", () => {
  const arret = jugerSuite(copies().slice(0, 2), { fin: "delai" });
  assert.deepEqual([arret.verdict, arret.score], ["rate", "2 sur 6 étapes"]);
  const perdue = copies();
  perdue[2] = undefined;
  const banc = jugerSuite(perdue);
  assert.deepEqual([banc.verdict, banc.score], ["pas-verifie", undefined]);
});

test("suite : le faux fournisseur la joue de bout en bout, demande après demande", () => {
  const projet = projetDeTache(tacheDe("suite"));
  const messages = [];
  const etapes = demandesDe(tacheDe("suite")).map((demande) => {
    messages.push({ role: "user", content: demande });
    for (let tour = 0; ; tour += 1) {
      assert.ok(tour < 10, "le faux ne finit pas");
      const { outil } = decider({ tools: [{}], messages });
      if (!outil) break;
      if (outil.name === "write") projet.set(outil.input.filePath.replace("./", ""), outil.input.content);
      messages.push({ role: "assistant", content: [{ type: "tool_use" }] }, { role: "user", content: [{ type: "tool_result" }] });
    }
    return new Map(projet);
  });
  assert.equal(SCENARIOS.suite.demandes.length, 6);
  reussi(jugerSuite(etapes), "6 sur 6 étapes");
});

// --- Le banc : plusieurs demandes à la suite ----------------------------------------------------

function banc({ fins = ["repos", "repos", "repos"], refus } = {}) {
  const journal = [];
  const images = [];
  const gardees = [];
  const envoyees = [];
  const jouer = () => jouerDemandes({
    demandes: ["une", "deux", "trois"], journal: () => journal, images, image: async (nom) => images.push(nom), garder: async (n) => gardees.push(n),
    envoyer: async (demande, rang) => (envoyees.push(demande), refus === rang ? "composeur plein" : null),
    suivre: async (depuis) => {
      const rang = envoyees.length - 1;
      assert.deepEqual(depuis(), [], "le journal d'une demande ne porte rien des précédentes");
      journal.push({ evenement: "fin", modele: "m", usage: { sortie: rang + 1 }, coutNanodollars: 1_000 });
      return { fin: fins[rang], dureeMs: 10 * (rang + 1), premierSigneMs: rang + 1, premierMotMs: null, cartes: [{ commande: `c${rang}` }], textes: [`t${rang}`], erreur: null };
    },
  });
  return { jouer, gardees, envoyees };
}

test("plusieurs demandes : mesures, images et copie par demande", async () => {
  const { jouer, gardees } = banc();
  const vu = await jouer();
  assert.deepEqual([vu.fin, vu.dureeMs, vu.premierSigneMs, vu.textes, vu.cartes.length], ["repos", 60, 1, ["t0", "t1", "t2"], 3]);
  assert.deepEqual(vu.etapes.map((e) => [e.demande, e.jetons.sortie, e.images]), [["une", 1, ["demande-1"]], ["deux", 2, ["demande-2"]], ["trois", 3, ["demande-3"]]]);
  assert.deepEqual(gardees, [1, 2, 3]);
});

test("plusieurs demandes : une qui ne finit pas arrête la suite ; un envoi manqué est la panne du banc", async () => {
  const lente = banc({ fins: ["repos", "delai"] });
  const vu = await lente.jouer();
  assert.deepEqual([vu.fin, vu.etapes.length, lente.envoyees, lente.gardees], ["delai", 2, ["une", "deux"], [1, 2]]);
  const panne = await banc({ refus: 1 }).jouer();
  assert.deepEqual([panne.fin, panne.panne], ["panne", "demande 2 : composeur plein"]);
  assert.equal((await banc({ refus: 0 }).jouer()).fin, "panne");
});

test("le compte rendu dit le score et les mesures de chaque demande", () => {
  const etape = (demande) => ({ demande, fin: "repos", dureeMs: 61_000, cartes: [{}], dollars: 0.5, demandes: 3 });
  // Comme dans mesures.json : « demandes » y est le nombre de demandes au fournisseur.
  const tache = { id: "suite", capacite: tacheDe("suite").capacite, verdict: "rate", score: "3 sur 6 étapes", faits: [], demandes: 6, etapes: [etape("la première"), etape("la seconde")] };
  for (const rendu of [rendreResume({ mode: "faux", taches: [tache] }), rendreHtml({ mode: "faux", date: "d", taches: [tache] })]) {
    assert.match(rendu, /3 sur 6 étapes/);
    assert.match(rendu, /Demande 2 : repos, 61,0 s, 1 carte\(s\), 0,50000 \$/);
  }
  assert.match(rendreHtml({ mode: "faux", date: "d", taches: [tache] }), /la première[\s\S]*la seconde/);
});
