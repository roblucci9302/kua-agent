#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Le duel Kua contre OpenCode : ses listes fermées, les passages de chaque série et la
// seule ligne qu'un passage laisse sortir. Un nombre, une empreinte ou un nom d'ici : rien d'un exercice ne peut y entrer.
// Usage : node duel.mjs passages <premier|suite|reprise|tableau> [outil] [exercice]     les passages à jouer, en JSON
//         node duel.mjs sans-passage <motif> <fichier>                                  la ligne d'un passage qui n'a joué aucun exercice
// « sans-passage » lit, comme juger-vrai.mjs, KUA_DUEL_{OUTIL,EXERCICE,SERIE,MODELE,COMMIT,EMPREINTE}. Sortie : 0, ou 2 demande mal formée.
import { realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Tirés au sort avant tout passage, dans cet ordre (notes/duel-opencode.md). Le même ordre dans vrai.sh et dans le workflow. */
export const EXERCICES = [
  "gsea-proteomics", "ks-solver-cpp", "freecad-spring-clip", "sound-change-cascade", "production-planning", "photonic-waveguide-routing",
  "roy-polymorph-cn", "mvcc-lsm-compaction", "mp-checkpoint-consolidation", "cad-model", "atrx-vep-crispr", "telecom-entity-resolution",
];
/** Notre exercice : il sert à la protection, jamais au tableau. */
export const EXEMPLE = "exemple";
export const NOMS = { kua: "Kua", opencode: "OpenCode" };
export const OUTILS = Object.keys(NOMS);
export const MODELE = "deepseek/deepseek-v4.1-flash-1214";
/** Le nom porté par une ligne de la fausse IA. */
export const FAUX = "faux";
export const EFFORTS = ["par défaut", "none", "minimal", "low", "medium", "high", "xhigh", "max", "autre"];
const SERIES = ["premier", "suite", "reprise"];

/** Chaque issue et ses raisons. */
export const MOTIFS = {
  juste: ["note-1"],
  fausse: ["note-0", "moteur-arrete"],
  limite: ["temps", "plafond"],
  panne: ["fournisseur", "exception", "note-absente", "resultat", "aucune-demande", "harbor", "recuperation", "passerelle"],
  "non-parti": ["reserve"],
};
export const ISSUES = Object.keys(MOTIFS);
export const HORS_DE_PORTEE = "hors-de-portee";
/** Aucune machine d'exercice n'a tourné : il n'y avait pas de clé à contrôler. */
const SANS_MACHINE = ["reserve", "recuperation", "passerelle"];
export const SANS_OBJET = "sans-objet";
const CONTROLES = [HORS_DE_PORTEE, "accessible", "pas-pu-verifier", "absent", SANS_OBJET];

const hexa = (longueur) => (valeur) => typeof valeur === "string" && new RegExp(`^[0-9a-f]{${longueur}}$`).test(valeur);
const parmi = (liste) => (valeur) => liste.includes(valeur);
const compte = (valeur) => Number.isSafeInteger(valeur) && valeur >= 0;
const ouNul = (regle) => (valeur) => valeur === null || regle(valeur);
const CHAMPS = {
  outil: parmi(OUTILS),
  exercice: parmi([EXEMPLE, ...EXERCICES]),
  serie: parmi(SERIES),
  modele: parmi([MODELE, FAUX]),
  commit: hexa(40),
  empreinte: hexa(64),
  controle: parmi(CONTROLES),
  issue: parmi(ISSUES),
  motif: (valeur, { issue }) => ISSUES.includes(issue) && MOTIFS[issue].includes(valeur),
  coutDollars: ouNul((valeur) => Number.isFinite(valeur) && valeur >= 0),
  dureeSecondes: ouNul(compte),
  demandes: compte,
  efforts: (valeur) => Array.isArray(valeur) && valeur.every(parmi(EFFORTS)) && new Set(valeur).size === valeur.length,
  passees: ouNul(compte),
  ratees: ouNul(compte),
};

/** Les champs fautifs ; vide si la ligne est bonne. Une valeur refusée n'est jamais redite. */
export function validerLigne(ligne) {
  if (!ligne || typeof ligne !== "object" || Array.isArray(ligne)) return ["la ligne entière"];
  const fautes = Object.keys(CHAMPS).filter((nom) => !Object.hasOwn(ligne, nom) || !CHAMPS[nom](ligne[nom], ligne));
  if (Object.keys(ligne).some((nom) => !Object.hasOwn(CHAMPS, nom))) fautes.push("un champ inconnu");
  if ((ligne.controle === SANS_OBJET) !== SANS_MACHINE.includes(ligne.motif) && !fautes.includes("motif")) fautes.push("controle");
  return fautes;
}

/** Les passages d'une série ; lève si la demande sort des listes. */
export function passagesDe(serie, outil, exercice) {
  const tous = (noms) => noms.flatMap((nom) => OUTILS.map((un) => ({ outil: un, exercice: nom })));
  if (serie === "premier") return tous(EXERCICES.slice(0, 1));
  if (serie === "suite") return tous(EXERCICES.slice(1));
  if (serie === "tableau") return [];
  if (serie === "reprise" && OUTILS.includes(outil) && EXERCICES.includes(exercice)) return [{ outil, exercice }];
  throw new Error("série, outil ou exercice hors des listes");
}

/** Ce que vrai.sh sait du passage avant qu'il se joue. */
export const identiteDe = (environnement) => ({
  outil: environnement.KUA_DUEL_OUTIL,
  serie: environnement.KUA_DUEL_SERIE,
  modele: environnement.KUA_DUEL_MODELE,
  commit: environnement.KUA_DUEL_COMMIT,
  empreinte: environnement.KUA_DUEL_EMPREINTE,
});

function sansPassage(motif, environnement) {
  const ligne = {
    ...identiteDe(environnement), exercice: environnement.KUA_DUEL_EXERCICE, modele: environnement.KUA_DUEL_MODELE === "deepseek" ? MODELE : FAUX, controle: SANS_OBJET,
    issue: ISSUES.find((issue) => MOTIFS[issue].includes(motif)), motif, coutDollars: null, dureeSecondes: null, demandes: 0, efforts: [], passees: null, ratees: null,
  };
  const fautes = validerLigne(ligne);
  if (fautes.length > 0) throw new Error(`ligne refusée : ${fautes.join(", ")}`);
  return ligne;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [geste, ...args] = process.argv.slice(2);
  try {
    if (geste === "passages") console.log(JSON.stringify(passagesDe(...args)));
    else if (geste === "sans-passage" && args.length === 2) {
      const ligne = JSON.stringify(sansPassage(args[0], process.env));
      writeFileSync(args[1], `${ligne}\n`);
      console.log(ligne);
    } else throw new Error("usage : duel.mjs passages <série> [outil] [exercice] | sans-passage <motif> <fichier>");
  } catch (erreur) {
    console.error(`::error::${erreur.message}`);
    process.exitCode = 2;
  }
}
