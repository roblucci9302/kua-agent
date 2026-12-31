// Faux `gh` du banc d'écran (quotidien-10.mjs, quotidien-11.mjs, quotidien-16.mjs) : une seule demande de fusion, lue dans « demande.json » du dossier donné.
// Aucun réseau, aucun jeton. Chaque commande reçue est notée dans « journal.jsonl » ; ce qu'il ne connaît pas est refusé.
// Usage : node faux-gh.mjs --etat <dossier> <arguments de gh>

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DEMANDE = { numero: 7, titre: "Passe le taux à 2", depot: "banc/projet", url: "https://github.com/banc/projet/pull/7" };

// Vide quand ce module est seulement importé (quotidien-10.mjs y lit DEMANDE) : rien n'est alors joué.
const [drapeau, dossier, ...args] = process.argv.slice(2);
const [proprietaire, depot] = DEMANDE.depot.split("/");
const demande = () => {
  try { return JSON.parse(readFileSync(join(dossier, "demande.json"), "utf8")); } catch { return null; }
};
const rendre = (valeur) => ({ sortie: `${typeof valeur === "string" ? valeur : JSON.stringify(valeur)}\n` });
const echec = (erreur) => ({ code: 1, erreur: `${erreur}\n` });
// Les mots de ce refus ne doivent pas faire croire à un champ inconnu de GitHub (PRStatusPoller.ts).
const REFUS = { ...echec("faux gh : commande refusée"), refus: true };

const vue = (d) => ({
  id: "PR_banc", number: DEMANDE.numero, title: DEMANDE.titre, body: "", url: DEMANDE.url, state: d.etat, isDraft: false,
  reviewDecision: "", additions: 1, deletions: 1, changedFiles: 1, headRefName: d.branche, baseRefOid: d.base,
  headRefOid: d.tete, mergeCommit: null, author: { login: "banc" }, createdAt: "2026-01-01T00:00:00Z",
  statusCheckRollup: [], reviewRequests: [], reviews: [], mergeable: "MERGEABLE", mergeStateStatus: "CLEAN",
  autoMergeRequest: null,
});

const lireGit = (...suite) => execFileSync("git", suite, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const brancheCourante = () => lireGit("rev-parse", "--abbrev-ref", "HEAD");

function ecrireDemande(valeur) {
  const fichier = join(dossier, "demande.json");
  writeFileSync(`${fichier}.neuf`, JSON.stringify(valeur));
  renameSync(`${fichier}.neuf`, fichier);
}

function creer(options) {
  if (demande()) return echec("faux gh : une demande existe déjà pour ce projet");
  const rang = options.indexOf("--base");
  const nom = rang >= 0 ? options[rang + 1] : "";
  let base;
  try {
    base = lireGit("rev-parse", "--verify", `refs/remotes/origin/${nom}`);
  } catch {
    return echec("faux gh : base absente ou inconnue du dépôt distant");
  }
  // « creation-perdue » (témoin) : la commande est acceptée et rien n'est enregistré.
  if (!existsSync(join(dossier, "creation-perdue"))) {
    ecrireDemande({ etat: "OPEN", branche: brancheCourante(), tete: lireGit("rev-parse", "HEAD"), base });
  }
  return rendre(DEMANDE.url);
}

function voir(nom) {
  const d = demande();
  // Le vrai `gh` prend aussi l'adresse de la demande, quel que soit le nom de la branche.
  if (d && nom === DEMANDE.url) return rendre(vue(d));
  const branche = nom && !nom.startsWith("-") ? nom : brancheCourante();
  return d?.branche === branche ? rendre(vue(d)) : echec(`no pull requests found for branch "${branche}"`);
}

function fusionner([url, ...options]) {
  const d = demande();
  const tete = options[options.indexOf("--match-head-commit") + 1];
  if (!d || url !== DEMANDE.url || tete !== d.tete || d.etat !== "OPEN") return echec("faux gh : cette fusion ne peut pas se faire");
  // `garder` (témoin) : la commande est acceptée et rien ne change.
  if (d.garder) return {};
  ecrireDemande({ ...d, etat: "MERGED" });
  return {};
}

/** La demande, ses fichiers, un commentaire sur une ligne, un avis : ce que `gh api` rend de « pulls/7 ». */
function relire(suite) {
  const apres = (nom) => (suite.includes(nom) ? suite[suite.indexOf(nom) + 1] : "");
  const racine = `repos/${DEMANDE.depot}/pulls/${DEMANDE.numero}`;
  const chemin = suite.find((a) => a.startsWith(racine))?.slice(racine.length);
  const d = demande();
  if (chemin === undefined || !d || apres("--hostname") !== "github.com") return REFUS;
  if (apres("--method") === "GET") {
    if (!chemin) {
      return rendre({ number: DEMANDE.numero, html_url: DEMANDE.url, state: d.etat === "OPEN" ? "open" : "closed",
        merged: d.etat === "MERGED", changed_files: fichiers(d).length, head: { sha: d.tete }, base: { sha: d.base } });
    }
    return chemin.startsWith("/files?") ? rendre(fichiers(d)) : REFUS;
  }
  const envoi = JSON.parse(readFileSync(apres("--input"), "utf8"));
  const garder = (valeur) => {
    // `sourd` (témoin) : l'envoi est accepté et rien n'est enregistré.
    if (!d.sourd) appendFileSync(join(dossier, "relectures.jsonl"), `${JSON.stringify(valeur)}\n`);
  };
  if (chemin === "/comments") {
    garder({ genre: "commentaire", fichier: envoi.path, ligne: envoi.line, cote: envoi.side, corps: envoi.body });
    return rendre({ id: 1, commit_id: envoi.commit_id, path: envoi.path, line: envoi.line, side: envoi.side });
  }
  if (chemin === "/reviews") {
    garder({ genre: "avis", avis: envoi.event, corps: envoi.body });
    const etat = { APPROVE: "APPROVED", REQUEST_CHANGES: "CHANGES_REQUESTED", COMMENT: "COMMENTED" }[envoi.event];
    return rendre({ id: 2, commit_id: envoi.commit_id, state: etat });
  }
  return REFUS;
}

/** Les fichiers changés, lus par git entre la base et la tête de la demande. */
function fichiers({ base, tete }) {
  return lireGit("diff", "--numstat", base, tete).split("\n").filter(Boolean).map((l) => {
    const [plus, moins, nom] = l.split("\t");
    const diff = lireGit("diff", base, tete, "--", nom);
    return { filename: nom, status: "modified", additions: Number(plus), deletions: Number(moins), patch: diff.slice(diff.indexOf("@@")) };
  });
}

function interroger(suite) {
  if (suite[0] === "--hostname") return relire(suite);
  if (suite[0] === `repos/${DEMANDE.depot}` && suite.length === 1) return rendre({ allow_auto_merge: false });
  const d = demande();
  if (suite[0] !== "graphql" || !d || !suite.some((a) => a.startsWith("query=") && a.includes("reviewThreads"))) return REFUS;
  return rendre({ data: { repository: { pullRequest: {
    baseRefOid: d.base, headRefOid: d.tete, viewerDidAuthor: !d.relecteur,
    reviewThreads: { totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
    timelineItems: { pageInfo: { hasPreviousPage: false }, nodes: [] }, comments: { nodes: [] },
  } } } });
}

function repondre([groupe, action, ...suite]) {
  if (groupe === "--version") return rendre("gh version 2.0.0 (faux, banc de Kua)");
  if (groupe === "api") return interroger([action, ...suite]);
  if (groupe === "repo" && action === "view") {
    return rendre({ owner: { login: proprietaire }, name: depot, mergeCommitAllowed: true, squashMergeAllowed: true,
      rebaseMergeAllowed: true, viewerPermission: "ADMIN" });
  }
  if (groupe !== "pr") return REFUS;
  if (action === "create") return creer(suite);
  if (action === "view") return voir(suite[0]);
  if (action === "list") return rendre(demande()?.etat === "OPEN" ? [vue(demande())] : []);
  if (action === "checks") return rendre([]);
  if (action === "merge") return fusionner(suite);
  return REFUS;
}

if (drapeau === "--etat") {
  const { code = 0, sortie = "", erreur = "", refus = false } = repondre(args);
  appendFileSync(join(dossier, "journal.jsonl"), `${JSON.stringify({ args, code, refus, le: Date.now() })}\n`);
  process.stdout.write(sortie);
  process.stderr.write(erreur);
  process.exitCode = code;
}
