#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Juge un vrai exercice : Harbor donne la note, le journal de la passerelle dit la
// dépense et les pannes. juger.mjs garde l'exercice d'exemple. Le compte rendu est public : rien de l'exercice n'y entre, ni texte, ni
// commande, ni message d'erreur ; seuls des nombres, des noms d'une liste fermée et le type de l'exception.
// Usage : node juger-vrai.mjs <dossier du job de Harbor> <journal de la passerelle> <nom> [--attendu juste|fausse|pas-pu-verifier]
// Sortie : 0 issue (juste ou fausse, ou celle attendue) et coût rendus, 1 sinon, 2 demande mal formée, 3 pas exactement un essai.
import { closeSync, constants, fstatSync, openSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { NANODOLLARS } from "../passerelle/prix.ts";

const ISSUES = ["juste", "fausse", "pas-pu-verifier"];
const TAILLE_MAX = 128 * 1024 * 1024;
/** Le moteur s'est arrêté en erreur. Harbor choisit entre ces noms d'après des mots lus dans sa sortie : ils ne disent pas à qui la faute. */
const ARRETS_DU_MOTEUR = [
  "NonZeroAgentExitCodeError", "ApiError", "ApiRateLimitError", "ApiInternalServerError", "ApiOverloadedError", "ApiConnectionClosedError", "ApiResponseStalledError",
  "UnknownApiError", "NetworkConnectionError", "ApiConnectionError", "ApiUsageLimitError", "UnsupportedModelParametersError", "AgentAuthenticationError", "ModelNotFoundError",
  "ApiProviderResourceNotFoundError", "ContextWindowExceededError", "OutputTokenExceededError", "ContextLengthExceededError", "OutputLengthExceededError", "AgentSafetyRefusalError",
];
const OUTILS = [
  "apply_patch", "bash", "compact", "edit", "get_context_info", "glob", "grep", "invalid", "kilo_local_recall", "kilo_memory_recall", "kilo_memory_save", "list", "lsp", "open_plan",
  "plan_exit", "question", "read", "semantic_search", "skill", "task", "todoread", "todowrite", "webfetch", "websearch", "write",
];
const FINS_D_OUTIL = { completed: "+", error: "-" };
const EFFORTS = ["par défaut", "none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** Le moteur réessaie, et un sous-agent peut finir après le refus qui l'arrête : la panne est cherchée dans les dernières demandes. */
const DERNIERES = 3;
/** Une demande sans outil est un titre, court, ou un résumé de la conversation entière. */
const OCTETS_D_UN_RESUME = 30_000;

/** Un fichier que l'exercice a pu écrire : jamais un lien, un tube ni un fichier démesuré. `undefined` : pas lu. */
function lireSur(chemin) {
  let fichier;
  try {
    // O_NONBLOCK : ouvrir un tube sans personne au bout n'attend pas.
    fichier = openSync(chemin, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const infos = fstatSync(fichier);
    return infos.isFile() && infos.size <= TAILLE_MAX ? readFileSync(fichier, "utf8") : undefined;
  } catch {
    return undefined;
  } finally {
    if (fichier !== undefined) closeSync(fichier);
  }
}

const enJson = (texte) => {
  try {
    const lu = JSON.parse(texte);
    return lu && typeof lu === "object" ? lu : undefined;
  } catch {
    return undefined;
  }
};
const lignesDe = (texte = "") => texte.split("\n").map(enJson).filter(Boolean);

/** Un coût n'est « lu » que si le fournisseur l'a écrit au moins une fois. */
function lireJournal(chemin) {
  const lignes = lignesDe(lireSur(chemin));
  const departs = lignes.filter(({ evenement }) => evenement === "depart").map(({ forme }) => forme ?? {});
  const demandes = lignes.filter(({ evenement, modele, code }) => ["fin", "panne", "refus"].includes(evenement) && (modele || code));
  const reglees = demandes.filter(({ coutNanodollars }) => typeof coutNanodollars === "number");
  const ecrites = reglees.filter(({ coutFournisseurNanodollars }) => coutFournisseurNanodollars !== undefined);
  return {
    demandes,
    mesures: {
      coutDollars: ecrites.length > 0 ? reglees.reduce((somme, { coutNanodollars }) => somme + coutNanodollars, 0) / NANODOLLARS : null,
      demandes: departs.length,
      pannes: demandes.filter(enPanne).length,
      sansCoutEcrit: reglees.length - ecrites.length,
      resumes: departs.filter(({ outils, octets }) => outils === 0 && octets >= OCTETS_D_UN_RESUME).length,
      efforts: [...new Set(departs.map(({ effort }) => (EFFORTS.includes(effort) ? effort : "autre")))],
    },
  };
}

/** Notre plafond, atteint, ou trop bas pour une seule demande. */
const auPlafond = ({ code, cause }) => code === "kua_plafond" || (code === "kua_contexte" && cause === "plafond");
/** L'affaire du moteur : une conversation trop longue, une demande mal formée ou à une mauvaise adresse. */
const FAUTES_DU_MOTEUR = ["kua_contexte", "kua_demande", "kua_route"];
/** Une réponse coupée compte, sauf si le moteur est parti sans l'attendre. */
const enPanne = ({ evenement, code, interrompue, clientParti }) =>
  clientParti !== true && !FAUTES_DU_MOTEUR.includes(code) && (evenement !== "fin" || code !== undefined || interrompue === true);

/** Les vérifications de l'exercice, au format CTRF quand il en écrit un : des nombres et des rangs, jamais leurs noms. */
function lireVerifications(dossier) {
  const { summary, tests } = enJson(lireSur(join(dossier, "verifier", "ctrf.json")) ?? "")?.results ?? {};
  const { passed: passees, failed: ratees } = summary ?? {};
  if (!Number.isSafeInteger(passees) || !Number.isSafeInteger(ratees)) return null;
  return { passees, ratees, rangs: (Array.isArray(tests) ? tests : []).flatMap((un, rang) => (un?.status === "failed" ? [rang + 1] : [])) };
}

/** « bash+ » réussi, « bash- » raté, « bash? » ni l'un ni l'autre ; `null` : trace pas lue. */
function lireOutils(dossier) {
  const trace = lireSur(join(dossier, "agent", "opencode.txt"));
  if (trace === undefined) return null;
  return lignesDe(trace).filter(({ type }) => type === "tool_use").map(({ part }) => {
    const nom = OUTILS.includes(part?.tool) ? part.tool : "autre";
    const etat = part?.state?.status;
    return `${nom}${Object.hasOwn(FINS_D_OUTIL, etat ?? "") ? FINS_D_OUTIL[etat] : "?"}`;
  });
}

function decider(resultat, demandes, aucuneDemande) {
  const pasPu = (raison) => ({ issue: "pas-pu-verifier", raison });
  if (!resultat) return pasPu("result.json absent ou illisible");
  const { exception_info: panne, agent_execution: execution, verifier_result: jugement } = resultat;
  const type = panne ? String(panne.exception_type).replace(/\W/g, "").slice(0, 60) : undefined;
  if (type === "AgentTimeoutError") return pasPu("notre limite de temps est atteinte");
  // Avant que l'agent parte, la même exception est une panne de l'installation.
  if (type && (!execution?.started_at || !ARRETS_DU_MOTEUR.includes(type))) return pasPu(`exception ${type}`);
  const note = jugement?.rewards?.reward;
  if (note !== 0 && note !== 1) return pasPu(`note absente ou inattendue${type ? ` (${type})` : ""}`);
  // Harbor dit « non valable » toute note qui suit une panne d'IA : sans exception, elle l'est pour une autre raison.
  if (resultat.reward_valid === false && !type) return pasPu("note déclarée non valable par Harbor");
  if (aucuneDemande) return pasPu("aucune demande n'est passée par la passerelle");
  if (note === 1) return { issue: "juste", raison: "note 1" };
  if (demandes.some(auPlafond)) return pasPu("notre plafond de dépense est atteint");
  if (type && demandes.slice(-DERNIERES).some(enPanne)) return pasPu(`panne de la passerelle ou du fournisseur (${type})`);
  return { issue: "fausse", raison: type ? `note 0, moteur arrêté en erreur (${type})` : "note 0" };
}

function dureeDe({ started_at: debut, finished_at: fin } = {}) {
  const secondes = Math.round((Date.parse(fin) - Date.parse(debut)) / 1000);
  return Number.isFinite(secondes) ? secondes : null;
}

export function jugerVrai(dossier, journal) {
  const resultat = enJson(lireSur(join(dossier, "result.json")) ?? "");
  const { demandes, mesures } = lireJournal(journal);
  return { ...decider(resultat, demandes, mesures.demandes === 0), ...mesures, dureeSecondes: dureeDe(resultat?.agent_execution ?? undefined), verifications: lireVerifications(dossier), outils: lireOutils(dossier) };
}

const enTexte = (valeur, dire) => (valeur === null ? "pas lu" : dire(valeur));

function rediger(nom, lu) {
  return [
    `${nom} : ${lu.issue} (${lu.raison})`,
    `coût : ${enTexte(lu.coutDollars, (cout) => `${cout.toFixed(2).replace(".", ",")} $`)}${lu.sansCoutEcrit > 0 ? `, dont ${lu.sansCoutEcrit} demande(s) au prix de notre table` : ""}`,
    `durée de l'agent : ${enTexte(lu.dureeSecondes, (secondes) => `${Math.round(secondes / 60)} min`)}`,
    `demandes : ${lu.demandes}, dont ${lu.resumes} résumé(s) de la conversation, ${lu.pannes} en panne chez le fournisseur ou la passerelle ; effort : ${lu.efforts.join(", ") || "pas lu"}`,
    `vérifications de l'exercice : ${enTexte(lu.verifications, ({ passees, ratees, rangs }) => `${passees} passée(s), ${ratees} ratée(s)${rangs.length > 0 ? `, n° ${rangs.join(", ")}` : ""}`)}`,
    "sorties vers les services de Kilo : pas vérifié ici, l'exercice a internet",
    `outils : ${enTexte(lu.outils, (outils) => (outils.length > 0 ? `${outils.length} : ${outils.join(" ")}` : "aucun"))}`,
  ];
}

export function principal(args, ecrire = console.log) {
  const [dossier, journal, nom, option, attendu, ...reste] = args;
  const formee = dossier && journal && /^[a-z][a-z-]{0,60}$/.test(nom ?? "") && reste.length === 0;
  if (!formee || (option !== undefined && (option !== "--attendu" || !ISSUES.includes(attendu)))) {
    ecrire(`Usage : juger-vrai.mjs <dossier du job> <journal> <nom> [--attendu ${ISSUES.join("|")}]`);
    return 2;
  }
  let essais;
  try {
    essais = readdirSync(dossier, { withFileTypes: true }).filter((entree) => entree.isDirectory() && !entree.name.startsWith("."));
  } catch {
    essais = [];
  }
  if (essais.length !== 1) {
    ecrire(`${nom} : pas-pu-verifier (${essais.length} essai(s) rangé(s) par Harbor, un seul attendu)`);
    return 3;
  }
  const lu = jugerVrai(join(dossier, essais[0].name), journal);
  for (const ligne of rediger(nom, lu)) ecrire(ligne);
  const rendue = option ? lu.issue === attendu : lu.issue !== "pas-pu-verifier";
  return rendue && lu.coutDollars !== null ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = principal(process.argv.slice(2));
