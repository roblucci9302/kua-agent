#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Le tableau du duel Kua contre OpenCode et sa conclusion, selon la règle écrite avant tout
// passage : une issue par outil et par exercice, test des signes dans les deux sens, une chance sur huit au plus pour un indice, dix
// paires au moins. Ne lit que des lignes au schéma de duel.mjs ; une ligne refusée arrête tout, une paire incomplète est nommée.
// Usage : node comparer-duel.mjs <dossier des lignes> <commit>                                    le tableau
//         node comparer-duel.mjs <dossier des lignes> <commit> --reprise <outil> <exercice> <deepseek|faux>   ce passage peut-il être repris ?
// Sortie : 0 dix paires jugées (ou reprise permise), 1 moins de dix (ou reprise refusée), 2 demande mal formée, 3 lignes absentes ou refusées.
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { EXEMPLE, EXERCICES, FAUX, HORS_DE_PORTEE, MODELE, NOMS, OUTILS, SANS_OBJET, validerLigne } from "./duel.mjs";

const PAIRES_MIN = 10;
const HASARD_MAX = 1 / 8;
const NOM_DU_FICHIER = "ligne-duel.json";
const TAILLE_MAX = 10_000;
const PAS_JUGEES = { panne: "en panne", "non-parti": "non parti" };
const EN_CLAIR = { juste: "juste", fausse: "fausse", limite: "arrêté à une limite", ...PAS_JUGEES };

/** Test des signes, dans les deux sens : la chance d'un écart au moins aussi grand entre deux outils qui se valent. */
export function hasard(a, b) {
  const total = a + b;
  let cas = 1;
  let somme = 0;
  for (let rang = 0; rang <= Math.min(a, b); rang += 1) {
    somme += cas;
    cas = (cas * (total - rang)) / (rang + 1);
  }
  return Math.min(1, (2 * somme) / 2 ** total);
}

const controleBon = ({ controle }) => controle === HORS_DE_PORTEE || controle === SANS_OBJET;
const leCouple = ({ outil, exercice }) => `${exercice} avec ${NOMS[outil]}`;

function refusDe(lignes, commit) {
  const refus = [];
  const bonnes = lignes.filter((ligne, rang) => {
    const fautes = validerLigne(ligne);
    if (fautes.length > 0) refus.push(`ligne ${rang + 1} mal formée : ${fautes.join(", ")}`);
    return fautes.length === 0;
  });
  for (const ligne of bonnes) {
    const nom = leCouple(ligne);
    if (ligne.modele === FAUX) refus.push(`${nom} : jouée devant la fausse IA`);
    if (ligne.exercice === EXEMPLE) refus.push(`${nom} : l'exemple ne compte pas`);
    if (ligne.commit !== commit) refus.push(`${nom} : autre commit`);
    if (!controleBon(ligne)) refus.push(`${nom} : la clé n'est pas prouvée hors de portée`);
  }
  for (const outil of OUTILS)
    if (new Set(bonnes.filter((ligne) => ligne.outil === outil).map(({ empreinte }) => empreinte)).size > 1) refus.push(`${NOMS[outil]} : plus d'une empreinte`);
  for (const [nom, deuxFois] of Map.groupBy(bonnes, leCouple)) {
    const reprises = deuxFois.filter(({ serie }) => serie === "reprise");
    const premiers = deuxFois.filter(({ serie }) => serie !== "reprise");
    // La reprise unique d'une panne : rien d'autre ne se joue deux fois.
    if (premiers.length !== 1 || reprises.length > 1 || (reprises.length === 1 && premiers[0].issue !== "panne")) refus.push(`${nom} : une seule reprise, et seulement après une panne`);
  }
  return refus;
}

const memeEffort = (a, b) => JSON.stringify([...a.efforts].sort()) === JSON.stringify([...b.efforts].sort());

function enPourcent(chance) {
  if (chance < 0.001) return "moins de 0,1 %";
  return `${String(Math.round(chance * 1000) / 10).replace(".", ",")} %`;
}

function conclusionDe(jugees, kuaSeul, opencodeSeul) {
  if (jugees < PAIRES_MIN) return "pas assez de paires";
  const chance = hasard(kuaSeul, opencodeSeul);
  const suite = `(chance que ce soit le hasard : ${enPourcent(chance)})`;
  if (chance > HASARD_MAX) return `pas de différence démontrée ${suite}`;
  return `indice en faveur ${kuaSeul > opencodeSeul ? "de Kua" : "d'OpenCode"} ${suite}`;
}

export function comparer(lignes, { commit }) {
  const refus = refusDe(lignes, commit);
  if (refus.length > 0) return { refus, conclusion: null };
  // La reprise passe devant la panne qu'elle remplace, quel que soit l'ordre des fichiers.
  const retenue = (outil, exercice) => {
    const siennes = lignes.filter((ligne) => ligne.outil === outil && ligne.exercice === exercice);
    return siennes.find(({ serie }) => serie === "reprise") ?? siennes[0];
  };
  const paires = EXERCICES.map((exercice) => {
    const [kua, opencode] = OUTILS.map((outil) => retenue(outil, exercice));
    const raisons = [kua, opencode].flatMap((ligne, rang) => {
      const nom = NOMS[OUTILS[rang]];
      if (!ligne) return [`${nom} sans ligne`];
      return Object.hasOwn(PAS_JUGEES, ligne.issue) ? [`${nom} ${PAS_JUGEES[ligne.issue]}`] : [];
    });
    if (raisons.length === 0 && !memeEffort(kua, opencode)) raisons.push("effort différent");
    return { exercice, kua, opencode, raisons };
  });
  const jugees = paires.filter(({ raisons }) => raisons.length === 0);
  const seul = (un, autre) => jugees.filter((paire) => paire[un].issue === "juste" && paire[autre].issue !== "juste").length;
  const [kuaSeul, opencodeSeul] = [seul("kua", "opencode"), seul("opencode", "kua")];
  const totaux = Object.fromEntries(OUTILS.map((outil) => {
    const siennes = jugees.map((paire) => paire[outil]);
    return [outil, {
      justes: siennes.filter(({ issue }) => issue === "juste").length,
      limites: siennes.filter(({ issue }) => issue === "limite").length,
      // Tout ce qui a été dépensé, paires écartées et pannes reprises comprises.
      coutDollars: lignes.filter((ligne) => ligne.outil === outil).reduce((somme, { coutDollars }) => somme + (coutDollars ?? 0), 0),
      coutsPasLus: lignes.filter((ligne) => ligne.outil === outil && ligne.demandes > 0 && ligne.coutDollars === null).length,
    }];
  }));
  return {
    refus, paires, totaux, jugees: jugees.length, kuaSeul, opencodeSeul,
    hasard: hasard(kuaSeul, opencodeSeul),
    ecartees: paires.filter(({ raisons }) => raisons.length > 0).map(({ exercice, raisons }) => `${exercice} : ${raisons.join(", ")}`),
    reprises: lignes.filter(({ serie }) => serie === "reprise").map(leCouple),
    conclusion: conclusionDe(jugees.length, kuaSeul, opencodeSeul),
  };
}

/** `null` si le passage peut être repris ; sinon, pourquoi non. `lignes` : toutes celles déjà rendues à ce commit. */
export function reprisePermise(lignes, { outil, exercice, modele, commit }) {
  if (lignes.some((ligne) => validerLigne(ligne).length > 0)) return "une ligne est mal formée";
  // Les essais devant la fausse IA et les passages payés ne se mêlent pas.
  const comparables = lignes.filter((ligne) => ligne.commit === commit && ligne.modele === modele);
  if (!comparables.every(controleBon)) return "une clé n'a pas été prouvée hors de portée : plus rien ne part";
  const siennes = comparables.filter((ligne) => ligne.outil === outil && ligne.exercice === exercice);
  if (siennes.length === 0) return "ce passage n'a rendu aucune ligne à ce commit";
  if (siennes.length > 1) return "ce passage a déjà été repris";
  return siennes[0].issue === "panne" ? null : `ce passage n'est pas en panne (${siennes[0].issue})`;
}

const argent = (dollars) => (dollars === null ? "pas lu" : `${dollars.toFixed(2).replace(".", ",")} $`);

function rediger(lu) {
  const cases = (ligne) => {
    if (!ligne) return ["sans ligne", "", "", ""];
    const duree = ligne.dureeSecondes === null ? "pas lu" : `${Math.round(ligne.dureeSecondes / 60)} min`;
    return [EN_CLAIR[ligne.issue], argent(ligne.coutDollars), duree, String(ligne.demandes)];
  };
  const bilan = (outil) => {
    const { justes, limites, coutDollars, coutsPasLus } = lu.totaux[outil];
    const manque = coutsPasLus > 0 ? `, plus ${coutsPasLus} passage(s) au coût pas lu` : "";
    return `${NOMS[outil]} : ${justes} réussi(s) sur ${lu.jugees}, ${limites} arrêté(s) à une limite (non réussis) ; dépensé en tout : ${argent(coutDollars)}${manque}.`;
  };
  return [
    "| Exercice | Kua | prix | durée | demandes | OpenCode | prix | durée | demandes | |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...lu.paires.map(({ exercice, kua, opencode, raisons }) => `| ${[exercice, ...cases(kua), ...cases(opencode), raisons.length > 0 ? "écarté" : ""].join(" | ")} |`),
    "",
    ...OUTILS.map(bilan),
    `Paires jugées : ${lu.jugees} sur ${EXERCICES.length}. Kua seul réussit : ${lu.kuaSeul}. OpenCode seul réussit : ${lu.opencodeSeul}.`,
    ...lu.ecartees.map((une) => `Écarté : ${une}.`),
    ...lu.reprises.map((une) => `Repris une fois après une panne : ${une}.`),
    "",
    `Conclusion : ${lu.conclusion}.`,
  ];
}

/** Les lignes rangées sous un dossier ; lève si l'une n'est pas un petit fichier ordinaire en JSON. Rien de son contenu n'est redit. */
function lireLignes(dossier) {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((entree) => {
    const chemin = join(dossier, entree.name);
    if (entree.isDirectory()) return lireLignes(chemin);
    if (entree.name !== NOM_DU_FICHIER) throw new Error("un fichier inattendu parmi les lignes");
    const infos = lstatSync(chemin);
    if (!infos.isFile() || infos.size > TAILLE_MAX) throw new Error("une ligne n'est pas un petit fichier ordinaire");
    try {
      return [JSON.parse(readFileSync(chemin, "utf8"))];
    } catch {
      throw new Error("une ligne est illisible");
    }
  });
}

export function principal(args, ecrire = console.log) {
  const [dossier, commit, option, outil, exercice, modele, ...reste] = args;
  const reprise = option === "--reprise" && OUTILS.includes(outil) && EXERCICES.includes(exercice) && ["deepseek", FAUX].includes(modele) && reste.length === 0;
  if (!dossier || !/^[0-9a-f]{40}$/.test(commit ?? "") || !(option === undefined || reprise)) {
    ecrire("Usage : comparer-duel.mjs <dossier des lignes> <commit> [--reprise <outil> <exercice> <deepseek|faux>]");
    return 2;
  }
  let lignes;
  try {
    lignes = lireLignes(dossier);
    if (lignes.length === 0) throw new Error("aucune ligne");
  } catch (erreur) {
    ecrire(`Lignes pas lues : ${erreur.code ?? erreur.message}`);
    return 3;
  }
  if (reprise) {
    const raison = reprisePermise(lignes, { outil, exercice, commit, modele: modele === FAUX ? FAUX : MODELE });
    ecrire(raison === null ? "reprise permise : une panne, jamais reprise" : `reprise refusée : ${raison}`);
    return raison === null ? 0 : 1;
  }
  const lu = comparer(lignes, { commit });
  if (lu.refus.length > 0) {
    for (const une of lu.refus) ecrire(`Refusé : ${une}`);
    return 3;
  }
  for (const une of rediger(lu)) ecrire(une);
  return lu.jugees >= PAIRES_MIN ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = principal(process.argv.slice(2));
