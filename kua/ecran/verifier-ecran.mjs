#!/usr/bin/env node
// Vérifie un changement visible dans la vraie Kua.app : joue les étapes d'un scénario, chacune par un mode de
// kua/ecran/mesurer-coque.mjs (profil jetable, faux modèle local), et écrit rapport.html et rapport.json.
// Lancé par .github/workflows/kua-ecran.yml sur un Mac de GitHub (commande : kua/ecran/verifier-sur-github.sh).
// Usage : node kua/ecran/verifier-ecran.mjs <Kua.app> <scenario.json> --versions <versions.json> --agent-attendu <commit>
//           --editeur-attendu <commit> --run <numéro> --lancement <identifiant> [--sortie <dossier>]
//         node kua/ecran/verifier-ecran.mjs --controler <scenario.json>   (juge le scénario, n'ouvre rien)
// Les cinq options de GitHub sont obligatoires : Kua ne s'ouvre pas sur un poste. versions.json : les commits réels de
// l'application, résolus par kua/ecran/resoudre-versions.mjs dans une étape précédente (celle-ci n'a pas de jeton).
// Scénario (JSON, jamais exécuté) : { "titre", "etapes": [{ "nom", "attendu", "mode", "theme"?, "langue"?, "refus"? }] }
// Sortie : 0 VERT, 1 ROUGE, 2 usage, 3 INDÉTERMINÉ.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { reglageSansEffet } from "./reglages-sans-effet.mjs";
import { rendreHtml, verdictDe } from "./verifier-ecran-rapport.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
// Au-delà du plus long délai global du banc (300 s) et de son arrêt de Kua.
export const DELAI_GARDE_MS = 360_000;
// Le mode « langue » relance Kua six fois (délai global de 720 s).
export const DELAI_GARDE_LANGUE_MS = 750_000;
const DELAI_ARRET_MS = 10_000;
// Modes qui jouent vraiment un refus ou une panne.
export const MODES_REFUS = ["agent-refus", "agent-erreur", "agent-carte-erreur", "agent-une-panne", "agent-coupure", "agent-connexion", "agent-connexion-reessayer", "agent-textes", "agent-sans-serveur", "agent-compte-refus", "agent-compte-retrait", "agent-plafond", "agent-dossier", "agent-bac", "agent-script", "agent-script-tache", "agent-reglages-editeur", "agent-verificateur", "agent-sans-clic", "agent-arriere-sans-clic", "agent-reglages-perdus", "agent-efface-refus", "agent-page-web", "agent-sites", "agent-refus-famille", "agent-reprise-reglages-annuler", "agent-navigateur-public-refus", "agent-carnet-refus", "agent-carnet-executer-refus", "agent-carnet-sans-noyau", "agent-annexe-refus"];
const ETAPES_MIN = 2;
// Borne aussi la durée de kua-ecran.yml (timeout-minutes de l'étape qui ouvre Kua).
export const ETAPES_MAX = 5;
const TAILLE_MAX_SCENARIO = 16_384;
const LONGUEUR_MAX_TEXTE = 300;
const CLES_SCENARIO = ["titre", "etapes"];
const CLES = ["nom", "attendu", "mode", "theme", "langue", "refus"];
const THEMES = ["Kua clair", "Kua sombre"];
const RAPPORTS = ["rapport.html", "rapport.json"];
// Jamais données au banc, donc ni à Kua ni à l'agent. ACTIONS_ et GITHUB_ : jetons, et fichiers de commandes
// (GITHUB_ENV, GITHUB_PATH…) par lesquels un programme agirait sur les étapes suivantes du run.
const VARIABLES_SENSIBLES = /^(KILO|OPENCODE|ACTIONS|GITHUB)_|KEY|TOKEN|SECRET/i;
const COMMIT = /^[0-9a-f]{40}$/;
const USAGE = `usage : node kua/ecran/verifier-ecran.mjs <Kua.app> <scenario.json> --versions <versions.json> --agent-attendu <commit>
          --editeur-attendu <commit> --run <numéro> --lancement <identifiant> [--sortie <dossier>]
        node kua/ecran/verifier-ecran.mjs --controler <scenario.json>`;
// Toutes obligatoires, sauf avec --controler.
const OPTIONS_GITHUB = {
  "--versions": /./, "--agent-attendu": COMMIT, "--editeur-attendu": COMMIT, "--run": /^[1-9][0-9]{0,15}$/, "--lancement": /^[A-Za-z0-9-]{8,64}$/,
};
// Panne connue, pas toujours due au changement vérifié : dite, jamais rejouée d'office.
const VUE_INTROUVABLE = "vue de l'agent introuvable";
const PANNE_PASSAGERE = "La vue de l’agent ne s’est pas affichée. Cela arrive parfois sans rapport avec le changement : relancez la vérification pour trancher.";
const KUA_OUVERT = "Un Kua est peut-être resté ouvert : fermez-le à la main.";

class ErreurUsage extends Error {}
const INTERROMPUE = { raison: "interrompue avant la fin.", cause: "non-classe" };

export const kuaOuvert = (commandes) => commandes.some((c) => c.trim().endsWith("/Contents/MacOS/Kua"));
const attendre = (ms) => new Promise((fin) => setTimeout(fin, ms));

const DEFAUTS = {
  banc: join(ICI, "mesurer-coque.mjs"),
  listerProcessus: () => execFileSync("ps", ["-axo", "comm="], { encoding: "utf8" }).split("\n"),
  // Laisse à un Kua que le banc vient d'arrêter le temps de quitter la liste des processus.
  reposMs: 2_000,
  ecrireFichier: writeFileSync,
  signaux: process,
  delaiGardeMs: DELAI_GARDE_MS,
  delaiGardeLangueMs: DELAI_GARDE_LANGUE_MS,
  ecrire: (ligne) => console.log(ligne),
};

function lireArguments(argv) {
  const options = { positions: [], sortie: null, controler: false, github: null };
  const github = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--controler") options.controler = true;
    else if (argv[i] === "--sortie" && argv[i + 1]) options.sortie = resolve(argv[++i]);
    else if (OPTIONS_GITHUB[argv[i]]?.test(argv[i + 1] ?? "")) github[argv[i]] = argv[++i];
    else if (argv[i].startsWith("--")) throw new ErreurUsage(`option inconnue, incomplète ou mal formée : ${argv[i]}\n${USAGE}`);
    else options.positions.push(resolve(argv[i]));
  }
  if (options.positions.length !== (options.controler ? 1 : 2)) throw new ErreurUsage(USAGE);
  if (options.controler) return options;
  if (Object.keys(github).length !== Object.keys(OPTIONS_GITHUB).length) {
    throw new ErreurUsage(`cette vérification ne se joue que sur un Mac de GitHub (kua/ecran/verifier-sur-github.sh) : options manquantes\n${USAGE}`);
  }
  options.github = {
    versions: resolve(github["--versions"]), agent: github["--agent-attendu"], editeur: github["--editeur-attendu"],
    run: Number(github["--run"]), lancement: github["--lancement"],
  };
  return options;
}

// Le scénario peut venir d'une entrée de lancement : des données bornées, jamais du code.
function lireScenario(chemin) {
  try {
    const { size } = statSync(chemin);
    if (size > TAILLE_MAX_SCENARIO) throw new Error(`${size} octets, ${TAILLE_MAX_SCENARIO} au plus`);
    return JSON.parse(readFileSync(chemin, "utf8"));
  } catch (erreur) {
    throw new ErreurUsage(`scénario illisible (JSON attendu) : ${erreur.message}`);
  }
}

// La liste des modes vient du message d'usage du banc : lancé sans argument, il n'ouvre pas Kua.
function lireModes(banc) {
  const { stderr } = spawnSync(process.execPath, [banc], { encoding: "utf8", timeout: 30_000 });
  return /<Kua\.app>\s+<([a-z|-]+)>/.exec(stderr ?? "")?.[1].split("|") ?? null;
}

function validerScenario(scenario, modes) {
  const refuser = (message) => { throw new ErreurUsage(`scénario : ${message}`); };
  const texte = (v) => typeof v === "string" && v.trim() !== "";
  // Ces textes sont affichés dans le journal d'Actions, où une ligne « ::… » serait une commande.
  const uneLigne = (v, ou) => { if (/[\p{Cc}\u2028\u2029]/u.test(v) || v.length > LONGUEUR_MAX_TEXTE) refuser(`${ou} : une seule ligne, ${LONGUEUR_MAX_TEXTE} caractères au plus`); };
  if (!texte(scenario?.titre)) refuser("« titre » manquant");
  uneLigne(scenario.titre, "titre");
  const enTrop = Object.keys(scenario).find((cle) => !CLES_SCENARIO.includes(cle));
  if (enTrop) refuser(`clé inconnue « ${enTrop} »`);
  if (!Array.isArray(scenario.etapes) || scenario.etapes.length < ETAPES_MIN || scenario.etapes.length > ETAPES_MAX) refuser("il faut de deux à cinq étapes");
  scenario.etapes.forEach((etape, i) => {
    const ou = `étape ${i + 1}`;
    if (!etape || typeof etape !== "object") refuser(`${ou} : ce n’est pas une étape`);
    const inconnue = Object.keys(etape).find((cle) => !CLES.includes(cle));
    if (inconnue) refuser(`${ou} : clé inconnue « ${inconnue} »`);
    for (const cle of ["nom", "attendu", "mode"]) {
      if (!texte(etape[cle])) refuser(`${ou} : « ${cle} » manquant`);
      uneLigne(etape[cle], ou);
    }
    if (!modes.includes(etape.mode)) refuser(`${ou} : mode inconnu « ${etape.mode} » (modes : ${modes.join(", ")})`);
    if (etape.theme !== undefined && !THEMES.includes(etape.theme)) refuser(`${ou} : thème « ${THEMES.join(" » ou « ")} », écrit exactement ainsi`);
    if (etape.langue !== undefined && !["fr", "en"].includes(etape.langue)) refuser(`${ou} : langue « fr » ou « en »`);
    const sansEffet = reglageSansEffet(etape);
    if (sansEffet) refuser(`${ou} : ${sansEffet}`);
    if (etape.refus !== undefined && typeof etape.refus !== "boolean") refuser(`${ou} : « refus » vaut true ou false`);
    if (etape.refus && !MODES_REFUS.includes(etape.mode)) refuser(`${ou} : le mode « ${etape.mode} » ne joue ni refus ni panne (${MODES_REFUS.join(", ")})`);
  });
  if (!scenario.etapes.some((e) => e.refus)) refuser("il faut au moins une étape « refus: true » (un cas qui doit échouer)");
}

const lireJson = (chemin) => { try { return JSON.parse(readFileSync(chemin, "utf8")) ?? {}; } catch { return null; } };
const empreinte = (lecture) => { try { const v = lecture().trim(); return COMMIT.test(v) ? v : null; } catch { return null; } };
const numeroDeRun = (v) => Number.isSafeInteger(v) && v > 0;

// Versions demandées au lancement, face à celles de l'application (assemblage.json, runs résolus par
// versions.json, qui doit parler du même assemblage).
function ecartsAttendus(notes, versions, attendu) {
  const resolues = lireJson(attendu.versions);
  if (!resolues) return ["versions.json absent ou illisible"];
  const ecarts = [];
  const comparer = (qui, reel, voulu, memeAssemblage) => {
    if (!memeAssemblage) ecarts.push(`${qui} : versions.json ne parle pas de cet assemblage`);
    else if (!reel) ecarts.push(`${qui} : commit de construction illisible`);
    else if (reel !== voulu) ecarts.push(`${qui} : construit depuis ${reel.slice(0, 10)}, attendu ${voulu.slice(0, 10)}`);
  };
  const parCommit = notes.extension_commit !== undefined;
  versions.agent = empreinte(() => (parCommit ? notes.extension_commit : resolues.agent));
  versions.editeur = empreinte(() => resolues.editeur);
  comparer("agent", versions.agent, attendu.agent, parCommit || (numeroDeRun(notes.extension_run) && notes.extension_run === resolues.extension_run));
  comparer("éditeur", versions.editeur, attendu.editeur, numeroDeRun(notes.editeur_run) && notes.editeur_run === resolues.editeur_run);
  return ecarts;
}

// Ce qui empêche de commencer : un Kua déjà ouvert, ou une application pas prouvée à jour. Null, ou { raison, cause }.
function empechement(app, github, deps, versions) {
  try {
    if (kuaOuvert(deps.listerProcessus())) return { raison: "un Kua est déjà ouvert : fermez-le, puis relancez.", cause: "machine" };
  } catch (erreur) {
    return { raison: `la liste des programmes ouverts est illisible (${erreur.message}).`, cause: "machine" };
  }
  const notes = lireJson(join(dirname(app), "assemblage.json")) ?? {};
  const ecarts = ecartsAttendus(notes, versions, github);
  return ecarts.length === 0 ? null : { raison: `l’application n’est pas prouvée à jour (${ecarts.join(" ; ")}) : il faut la reconstruire.`, cause: "outil" };
}

const environnementSansCles = () => Object.fromEntries(Object.entries(process.env).filter(([nom]) => !VARIABLES_SENSIBLES.test(nom)));

// Les modes « agent- » sont isolés par le banc ; les autres ouvriraient Kua sur le vrai dossier personnel.
function environnementIsole() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kua-verif-perso-")));
  const env = environnementSansCles();
  delete env.ZDOTDIR;
  for (const nom of ["config", "data", "cache", "state"]) {
    env[`XDG_${nom.toUpperCase()}_HOME`] = join(home, nom);
    mkdirSync(join(home, nom));
  }
  // VSCODE_CLI : VS Code ne relit pas l'environnement du shell de connexion, qui rendrait ce qu'on a retiré.
  return { ...env, HOME: home, VSCODE_CLI: "1", ELECTRON_NO_ATTACH_CONSOLE: "1" };
}

function noterKua(remarques) {
  if (!remarques.includes(KUA_OUVERT)) remarques.push(KUA_OUVERT);
}

async function verifierKuaFerme(remarques, deps) {
  const ouvert = () => { try { return kuaOuvert(deps.listerProcessus()); } catch { return true; } };
  if (remarques.includes(KUA_OUVERT) || !ouvert()) return;
  await attendre(deps.reposMs);
  if (ouvert()) noterKua(remarques);
}

// Une étape. Le banc a son propre groupe de processus : le Ctrl-C d'un terminal ne le tue pas avant son rangement.
function lancerBanc(args, env, deps, etat) {
  const delaiMs = args[1] === "langue" ? deps.delaiGardeLangueMs : deps.delaiGardeMs;
  return new Promise((fin) => {
    const enfant = spawn(process.execPath, [deps.banc, ...args], { detached: true, stdio: ["ignore", "pipe", "pipe"], env });
    let texte = "";
    let delaiDepasse = false;
    let relance;
    for (const flux of [enfant.stdout, enfant.stderr]) flux.setEncoding("utf8").on("data", (bloc) => { texte += bloc; });
    const garde = setTimeout(() => {
      delaiDepasse = true;
      enfant.kill("SIGTERM");
      relance = setTimeout(() => enfant.kill("SIGKILL"), DELAI_ARRET_MS);
    }, delaiMs);
    etat.transmettre = (signal) => enfant.kill(signal);
    const finir = (code, signal) => {
      clearTimeout(garde);
      clearTimeout(relance);
      etat.transmettre = null;
      fin({ code, signal, delaiDepasse, journal: texte.split("\n").filter(Boolean) });
    };
    enfant.on("error", (erreur) => { texte += `${erreur.message}\n`; finir(null, null); });
    enfant.on("close", finir);
  });
}

// « machine » et « outil » demandent une preuve : ces pannes-là, Kua n'a pas pu les causer. Cherchées dans les seules
// lignes du banc qui disent sa propre panne, jamais dans un écart, qui cite l'écran.
const PANNES_PROUVEES = [
  [/^(démarrage|erreur) : .*\b(ENOSPC|EADDRINUSE)\b/, "machine"], // plus de place, port déjà pris
  [/^usage : /, "outil"], // arguments refusés avant tout lancement
  [/^démarrage : (introuvable :|ce mode ne se joue que|le mode « langue » ne se joue que)/, "outil"], // fichier du banc absent, mauvais poste
];

// Statut d'une étape d'après le banc ; une raison = la vérification n'a pas eu lieu. Un échec ou une étape non vérifiée
// porte sa cause : « travail » (le banc a mesuré un écart), « outil » ou « machine » (panne prouvée), sinon
// « non-classe » : tout ce que Kua peut avoir causé, ne pas démarrer compris.
function juger({ code, signal, delaiDepasse, journal }, capture) {
  const commence = (debut) => journal.some((l) => l.startsWith(debut));
  const prouvee = PANNES_PROUVEES.find(([motif]) => journal.some((l) => motif.test(l)))?.[1] ?? "non-classe";
  const non = (raison) => ({ statut: "indeterminee", cause: prouvee, raison });
  if (delaiDepasse) return non("le banc a dépassé le délai de garde");
  if (signal) return non(`le banc a été arrêté par le signal ${signal}`);
  if (code !== 0 && code !== 1) return non(`le banc n’a pas pu jouer le parcours (sortie ${code})`);
  if (code === 0 && (!commence("OK ") || commence("ÉCART "))) return non("le banc dit « bon » sans le montrer (aucune ligne OK, ou un écart)");
  if (code === 1 && !commence("ÉCART ")) return non("le banc s’est arrêté en erreur sans nommer d’écart");
  try { if (statSync(capture).size === 0) return non("l’image de l’écran est vide"); } catch { return non("l’image de l’écran manque"); }
  if (code === 0) return { statut: "reussi" };
  // La panne passagère connue, seule : le changement y est peut-être pour rien, on ne tranche pas.
  const passagere = journal.filter((l) => l.startsWith("ÉCART ")).every((l) => l.includes(VUE_INTROUVABLE));
  return { statut: "echec", cause: passagere ? "non-classe" : "travail" };
}

async function jouerEtapes(app, resultat, sortie, deps, etat) {
  for (const [i, etape] of resultat.etapes.entries()) {
    if (etat.interrompu) return INTERROMPUE;
    const image = `etape-${i + 1}.png`;
    const capture = join(sortie, image);
    const args = [app, etape.mode, "--capture", capture];
    if (etape.theme) args.push("--theme", etape.theme);
    if (etape.langue) args.push("--langue", etape.langue);
    deps.ecrire(`étape ${i + 1}/${resultat.etapes.length} : ${etape.nom} (${etape.mode})`);
    const perso = etape.mode.startsWith("agent-") ? null : environnementIsole();
    etat.lance = true;
    let banc;
    try {
      banc = await lancerBanc(args, perso ?? environnementSansCles(), deps, etat);
    } finally {
      try { if (perso) rmSync(perso.HOME, { recursive: true, force: true }); } catch {
        resultat.remarques.push(`le dossier temporaire ${perso.HOME} n’a pas pu être effacé.`);
      }
    }
    banc.journal.forEach(deps.ecrire);
    const { statut, raison, cause } = juger(banc, capture);
    Object.assign(etape, { statut, journal: banc.journal, capture: null, ...(cause && { cause }), ...(raison && { raison }) });
    try { if (statSync(capture).size > 0) etape.capture = image; } catch { /* pas d'image */ }
    if (banc.delaiDepasse || banc.signal) noterKua(resultat.remarques);
    if (statut === "echec" && banc.journal.some((l) => l.includes(VUE_INTROUVABLE))) resultat.remarques.push(PANNE_PASSAGERE);
    if (statut !== "reussi") await verifierKuaFerme(resultat.remarques, deps);
    if (etat.interrompu) return INTERROMPUE;
    if (raison) return { raison: `étape « ${etape.nom} » : ${raison}.`, cause };
    if (statut === "echec") return null;
  }
  return null;
}

function controler(cheminScenario, deps) {
  const modes = lireModes(deps.banc);
  if (!modes) throw new Error("la liste des parcours du banc est illisible.");
  validerScenario(lireScenario(cheminScenario), modes);
  deps.ecrire("[verifier-ecran] SCÉNARIO ACCEPTÉ");
  return 0;
}

async function verifier(argv, deps) {
  const options = lireArguments(argv);
  if (options.controler) return controler(options.positions[0], deps);
  const [app, cheminScenario] = options.positions;
  const scenario = lireScenario(cheminScenario);
  const modes = lireModes(deps.banc);
  const resultat = {
    titre: scenario?.titre, indetermine: null, remarques: [],
    lieu: { ou: "github", run: options.github.run, lancement: options.github.lancement },
    versions: { agent: null, editeur: null }, etapes: [],
  };
  if (modes) validerScenario(scenario, modes);
  else Object.assign(resultat, { indetermine: "la liste des parcours du banc est illisible.", cause: "outil" });
  resultat.etapes = (scenario?.etapes ?? []).map((e) => ({ ...e, statut: "non-jouee", journal: [], capture: null }));

  const sortie = options.sortie ?? mkdtempSync(join(tmpdir(), "kua-verif-"));
  mkdirSync(sortie, { recursive: true });
  // Rien d'une vérification précédente ne doit passer pour celle-ci.
  for (const [i] of resultat.etapes.entries()) rmSync(join(sortie, `etape-${i + 1}.png`), { force: true });

  const etat = { interrompu: false, transmettre: null, lance: false };
  // Le banc ne range pas sur un signal (Kua resterait ouvert) : au premier, on le laisse finir l'étape en cours ;
  // au second, on le lui transmet.
  const ecouteurs = ["SIGINT", "SIGTERM"].map((signal) => [signal, () => {
    if (etat.interrompu) return etat.transmettre?.(signal);
    etat.interrompu = true;
    deps.ecrire("Interruption : l’étape en cours se termine pour que Kua soit refermé (recommencer pour forcer).");
  }]);
  for (const [signal, ecouteur] of ecouteurs) deps.signaux.on(signal, ecouteur);
  try {
    const arreter = (arret) => { if (arret) Object.assign(resultat, { indetermine: arret.raison, cause: arret.cause }); };
    if (!resultat.indetermine) arreter(empechement(app, options.github, deps, resultat.versions));
    if (!resultat.indetermine) arreter(await jouerEtapes(app, resultat, sortie, deps, etat));
  } finally {
    for (const [signal, ecouteur] of ecouteurs) deps.signaux.off(signal, ecouteur);
    if (etat.lance) await verifierKuaFerme(resultat.remarques, deps);
    // Dites avant d'écrire le compte rendu : une écriture qui échoue ne doit pas les faire perdre.
    for (const remarque of resultat.remarques) deps.ecrire(`À lire : ${remarque}`);
  }

  const { code, mot, phrase } = verdictDe(resultat);
  resultat.modes = resultat.etapes.filter((e) => e.statut !== "non-jouee").map((e) => e.mode);
  try {
    deps.ecrireFichier(join(sortie, "rapport.html"), rendreHtml(resultat));
    deps.ecrireFichier(join(sortie, "rapport.json"), JSON.stringify({ verdict: mot, ...resultat }, null, 2));
  } catch (erreur) {
    effacerComptesRendus(sortie);
    throw new Error(`écriture du compte rendu impossible : ${erreur.message}`);
  }
  deps.ecrire(phrase);
  deps.ecrire(`compte rendu : ${join(sortie, "rapport.html")}`);
  deps.ecrire(`[verifier-ecran] ${mot}`);
  return code;
}

function effacerComptesRendus(dossier) {
  for (const nom of RAPPORTS) {
    try { rmSync(join(dossier, nom), { force: true }); } catch { /* dossier illisible : rien d'ancien à montrer */ }
  }
}

// `dependances` ne sert qu'aux essais (faux banc) : aucune option de la ligne de commande ne les atteint.
export async function principal(argv, dependances = {}) {
  const deps = { ...DEFAUTS, ...dependances };
  // Avant tout contrôle : même une erreur d'usage ne doit pas laisser l'ancien compte rendu d'un dossier réutilisé.
  argv.forEach((argument, i) => { if (argument === "--sortie" && argv[i + 1]) effacerComptesRendus(resolve(argv[i + 1])); });
  try {
    return await verifier(argv, deps);
  } catch (erreur) {
    const usage = erreur instanceof ErreurUsage;
    deps.ecrire(erreur.message);
    deps.ecrire(`[verifier-ecran] ${usage ? "USAGE" : "INDÉTERMINÉ"}`);
    return usage ? 2 : 3;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await principal(process.argv.slice(2));
}
