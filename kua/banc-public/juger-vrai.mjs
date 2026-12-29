#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Juge un vrai exercice : Harbor donne la note, le journal de la passerelle dit la
// dépense et les pannes. juger.mjs garde l'exercice d'exemple. Le compte rendu est public : rien de l'exercice n'y entre, ni texte, ni
// commande, ni message d'erreur ; seuls des nombres, des noms d'une liste fermée et le type de l'exception.
// Il rend aussi la ligne du duel, au schéma de duel.mjs, avec le verdict du contrôle de la clé pris avant que l'agent parte.
// Usage : node juger-vrai.mjs <dossier du job de Harbor> <journal de la passerelle> <relevé du contrôle de la clé> <exercice> [--attendu <issue>]
// Lit KUA_DUEL_{OUTIL,SERIE,MODELE,COMMIT,EMPREINTE} ; écrit la ligne dans KUA_DUEL_LIGNE.
// Sortie : 0 ligne rendue, clé hors de portée (et issue attendue) ; 1 sinon ; 2 demande mal formée.
import { closeSync, constants, fstatSync, openSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { NANODOLLARS } from "../passerelle/prix.ts";
import { EFFORTS, EXEMPLE, EXERCICES, FAUX, HORS_DE_PORTEE, ISSUES, MODELE, NOMS, identiteDe, validerLigne } from "./duel.mjs";

const TAILLE_MAX = 128 * 1024 * 1024;
/** Le moteur s'est arrêté en erreur. Harbor choisit entre ces noms d'après des mots lus dans sa sortie : ils ne disent pas à qui la faute. */
const ARRETS_DU_MOTEUR = [
  "NonZeroAgentExitCodeError", "ApiError", "ApiRateLimitError", "ApiInternalServerError", "ApiOverloadedError", "ApiConnectionClosedError", "ApiResponseStalledError",
  "UnknownApiError", "NetworkConnectionError", "ApiConnectionError", "ApiUsageLimitError", "UnsupportedModelParametersError", "AgentAuthenticationError", "ModelNotFoundError",
  "ApiProviderResourceNotFoundError", "ContextWindowExceededError", "OutputTokenExceededError", "ContextLengthExceededError", "OutputLengthExceededError", "AgentSafetyRefusalError",
];
/** Ceux de Kua et ceux d'OpenCode 2.6.7. */
const OUTILS = [
  "apply_patch", "bash", "cancel", "cd", "compact", "edit", "execute", "get_context_info", "glob", "grep", "invalid", "kilo_local_recall", "kilo_memory_recall", "kilo_memory_save", "list", "lsp", "open_plan",
  "patch", "plan_exit", "question", "read", "semantic_search", "shell", "skill", "subagent", "task", "todoread", "todowrite", "webfetch", "websearch", "write",
];
const FINS_D_OUTIL = { completed: "+", error: "-" };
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
      // Un titre, sans outil, a le sien.
      efforts: [...new Set(departs.filter(({ outils }) => outils > 0).map(({ effort }) => (EFFORTS.includes(effort) ? effort : "autre")))],
      modeles: [...new Set(departs.map(({ modele }) => (modele === MODELE ? MODELE : "autre")))],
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
  const panne = (motif, raison) => ({ issue: "panne", motif, raison });
  if (!resultat) return panne("resultat", "result.json absent ou illisible");
  const { exception_info: exception, agent_execution: execution, verifier_result: jugement } = resultat;
  const type = exception ? String(exception.exception_type).replace(/\W/g, "").slice(0, 60) : undefined;
  const muette = panne("aucune-demande", "aucune demande n'est passée par la passerelle");
  if (type === "AgentTimeoutError") return aucuneDemande ? muette : { issue: "limite", motif: "temps", raison: "notre limite de temps est atteinte" };
  // Avant que l'agent parte, la même exception est une panne de l'installation.
  if (type && (!execution?.started_at || !ARRETS_DU_MOTEUR.includes(type))) return panne("exception", `exception ${type}`);
  const note = jugement?.rewards?.reward;
  if (note !== 0 && note !== 1) return panne("note-absente", `note absente ou inattendue${type ? ` (${type})` : ""}`);
  // Harbor dit « non valable » toute note qui suit une panne d'IA : sans exception, elle l'est pour une autre raison.
  if (resultat.reward_valid === false && !type) return panne("note-absente", "note déclarée non valable par Harbor");
  if (aucuneDemande) return muette;
  const dernieres = demandes.slice(-DERNIERES);
  // Une demande trop grosse peut être refusée puis le travail continuer : seul compte le plafond qui a arrêté l'outil.
  if (dernieres.some(auPlafond)) return { issue: "limite", motif: "plafond", raison: "notre plafond de dépense est atteint" };
  if (note === 1) return { issue: "juste", motif: "note-1", raison: "note 1" };
  if (type && dernieres.some(enPanne)) return panne("fournisseur", `panne de la passerelle ou du fournisseur (${type})`);
  return type ? { issue: "fausse", motif: "moteur-arrete", raison: `note 0, moteur arrêté en erreur (${type})` } : { issue: "fausse", motif: "note-0", raison: "note 0" };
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

/** cle.mjs finit son relevé par un verdict, seul de sa sorte. Pas de verdict : contrôle absent ; plus d'un : pas pu vérifier. */
function lireControle(chemin) {
  const verdicts = (lireSur(chemin) ?? "").split("\n").filter((ligne) => ligne.startsWith("VERDICT"));
  if (verdicts.length === 0) return "absent";
  if (verdicts.length > 1) return "pas-pu-verifier";
  return { "VERDICT controler : HORS DE PORTEE": HORS_DE_PORTEE, "VERDICT controler : ACCESSIBLE": "accessible" }[verdicts[0]] ?? "pas-pu-verifier";
}

/** `undefined` si un autre modèle que le nôtre a servi, ou si un champ sort du schéma. */
function ligneDe(lu, exercice, controle, { outil, serie, modele, commit, empreinte }) {
  if (lu.modeles.some((un) => un !== MODELE) || !["deepseek", FAUX].includes(modele)) return undefined;
  const ligne = {
    outil, serie, modele: modele === FAUX ? FAUX : MODELE, commit, empreinte, exercice, controle, issue: lu.issue, motif: lu.motif,
    coutDollars: lu.coutDollars, dureeSecondes: lu.dureeSecondes, demandes: lu.demandes, efforts: lu.efforts,
    passees: lu.verifications?.passees ?? null, ratees: lu.verifications?.ratees ?? null,
  };
  return validerLigne(ligne).length === 0 ? ligne : undefined;
}

function rediger(nom, outil, lu, controle) {
  return [
    `${nom} avec ${NOMS[outil] ?? "un outil inconnu"} : ${lu.issue} (${lu.raison})`,
    `coût : ${enTexte(lu.coutDollars, (cout) => `${cout.toFixed(2).replace(".", ",")} $`)}${lu.sansCoutEcrit > 0 ? `, dont ${lu.sansCoutEcrit} demande(s) au prix de notre table` : ""}`,
    `durée de l'agent : ${enTexte(lu.dureeSecondes, (secondes) => `${Math.round(secondes / 60)} min`)}`,
    `demandes : ${lu.demandes}, dont ${lu.resumes} résumé(s) de la conversation, ${lu.pannes} en panne chez le fournisseur ou la passerelle ; effort des demandes avec outils : ${lu.efforts.join(", ") || "pas lu"}`,
    `vérifications de l'exercice : ${enTexte(lu.verifications, ({ passees, ratees, rangs }) => `${passees} passée(s), ${ratees} ratée(s)${rangs.length > 0 ? `, n° ${rangs.join(", ")}` : ""}`)}`,
    `clé pendant l'exercice : ${controle}`,
    "sorties vers les services de l'outil : pas vérifié ici, l'exercice a internet",
    `outils : ${enTexte(lu.outils, (outils) => (outils.length > 0 ? `${outils.length} : ${outils.join(" ")}` : "aucun"))}`,
  ];
}

const deposerDans = (chemin) => (ligne) => {
  if (chemin) writeFileSync(chemin, `${JSON.stringify(ligne)}\n`);
};

export function principal(args, { identite = identiteDe(process.env), ecrire = console.log, deposer = deposerDans(process.env.KUA_DUEL_LIGNE) } = {}) {
  const [dossier, journal, releve, nom, option, attendu, ...reste] = args;
  const formee = dossier && journal && releve && [EXEMPLE, ...EXERCICES].includes(nom) && reste.length === 0;
  if (!formee || (option !== undefined && (option !== "--attendu" || !ISSUES.includes(attendu)))) {
    ecrire(`Usage : juger-vrai.mjs <dossier du job> <journal> <relevé de la clé> <exercice> [--attendu ${ISSUES.join("|")}]`);
    return 2;
  }
  let essais;
  try {
    essais = readdirSync(dossier, { withFileTypes: true }).filter((entree) => entree.isDirectory() && !entree.name.startsWith("."));
  } catch {
    essais = [];
  }
  const seul = essais.length === 1;
  // Même sans essai rangé, ce que le journal dit de la dépense est rendu.
  const juge = jugerVrai(join(dossier, seul ? essais[0].name : ".aucun"), journal);
  const lu = seul ? juge : { ...juge, issue: "panne", motif: "harbor", raison: `${essais.length} essai(s) rangé(s) par Harbor, un seul attendu` };
  const controle = lireControle(releve);
  for (const une of rediger(nom, identite.outil, lu, controle)) ecrire(une);
  const ligne = ligneDe(lu, nom, controle, identite);
  if (!ligne) {
    ecrire("ligne du duel : non rendue, un champ sort du schéma ou un autre modèle a servi");
    return 1;
  }
  deposer(ligne);
  ecrire(JSON.stringify(ligne));
  return controle === HORS_DE_PORTEE && (option === undefined || lu.issue === attendu) ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = principal(process.argv.slice(2));
