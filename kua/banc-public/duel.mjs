#!/usr/bin/env node
// kua_change: fichier propre à Kua (banc public). Le duel de Kua contre un adversaire : ses listes fermées, les passages de chaque série et la
// seule ligne qu'un passage laisse sortir. Un nombre, une empreinte ou un nom d'ici : rien d'un exercice ne peut y entrer.
// Usage : node duel.mjs sans-passage <relevé du contrôle de la clé> <fichier>      la ligne d'un passage perdu : rien que des constantes
// Lit, comme juger-vrai.mjs, KUA_DUEL_{OUTIL,EXERCICE,SERIE,MODELE,COMMIT,EMPREINTE}, et MOTIF (vide ou « reserve ») et CONTROLE (vide ou
// « rate »), dits par les étapes d'avant. Sortie : 0, ou 2 demande mal formée.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Tirés au sort avant tout passage, dans cet ordre (notes/duel-opencode.md). Le même ordre dans vrai.sh et dans le workflow. */
export const EXERCICES = [
  "gsea-proteomics", "ks-solver-cpp", "freecad-spring-clip", "sound-change-cascade", "production-planning", "photonic-waveguide-routing",
  "roy-polymorph-cn", "mvcc-lsm-compaction", "mp-checkpoint-consolidation", "cad-model", "atrx-vep-crispr", "telecom-entity-resolution",
];
/** Notre exercice : il sert à la protection, jamais au tableau. */
export const EXEMPLE = "exemple";
export const NOMS = { kua: "Kua", opencode: "OpenCode", pi: "Pi" };
export const OUTILS = Object.keys(NOMS);
/** Un duel oppose Kua à un seul d'entre eux ; le premier par défaut, celui du duel déjà joué. */
export const ADVERSAIRES = OUTILS.filter((un) => un !== "kua");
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
  panne: ["fournisseur", "exception", "note-absente", "resultat", "aucune-demande", "harbor", "preparation", "interrompu"],
  "non-parti": ["reserve"],
};
export const ISSUES = Object.keys(MOTIFS);
/** « bon » : hors de portée, prouvé. « rate » : à portée. « absent » : pas atteint, ou sans conclusion ; l'outil ne part alors pas. */
export const BON = "bon";
const RATE = "rate";
const ABSENT = "absent";
/** Une clé à portée, ou un outil qui a pu faire une demande sans preuve : plus rien ne part, et il n'y a pas de tableau. */
export const cleEnDoute = ({ controle, demandes }) => controle === RATE || (controle === ABSENT && demandes !== 0);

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
  // Peut manquer à un passage perdu, jamais à un passage jugé : une ligne qui met la clé en doute ne se refuse pas pour si peu.
  empreinte: (valeur, { demandes }) => hexa(64)(valeur) || (valeur === null && !demandes),
  controle: parmi([BON, RATE, ABSENT]),
  issue: parmi(ISSUES),
  motif: (valeur, { issue }) => ISSUES.includes(issue) && MOTIFS[issue].includes(valeur),
  coutDollars: ouNul((valeur) => Number.isFinite(valeur) && valeur >= 0),
  dureeSecondes: ouNul(compte),
  // Aucune demande : rien n'a pu être jugé. Pas lue : le passage s'est perdu en route.
  demandes: (valeur, { issue, motif }) => (valeur === null ? motif === "interrompu" : compte(valeur) && (valeur > 0 || ["panne", "non-parti"].includes(issue))),
  efforts: (valeur) => Array.isArray(valeur) && valeur.every(parmi(EFFORTS)) && new Set(valeur).size === valeur.length,
  passees: ouNul(compte),
  ratees: ouNul(compte),
};

/** Les champs fautifs ; vide si la ligne est bonne. Une valeur refusée n'est jamais redite. */
export function validerLigne(ligne) {
  if (!ligne || typeof ligne !== "object" || Array.isArray(ligne)) return ["la ligne entière"];
  const fautes = Object.keys(CHAMPS).filter((nom) => !Object.hasOwn(ligne, nom) || !CHAMPS[nom](ligne[nom], ligne));
  if (Object.keys(ligne).some((nom) => !Object.hasOwn(CHAMPS, nom))) fautes.push("un champ inconnu");
  return fautes;
}

/** Les passages d'une série ; lève si la demande sort des listes. */
export function passagesDe(serie, outil, exercice, adversaire = ADVERSAIRES[0]) {
  if (!ADVERSAIRES.includes(adversaire)) throw new Error("adversaire hors de la liste");
  const paire = ["kua", adversaire];
  const tous = (noms) => noms.flatMap((nom) => paire.map((un) => ({ outil: un, exercice: nom })));
  if (serie === "premier") return tous(EXERCICES.slice(0, 1));
  if (serie === "suite") return tous(EXERCICES.slice(1));
  if (serie === "tableau") return [];
  if (serie === "reprise" && paire.includes(outil) && EXERCICES.includes(exercice)) return [{ outil, exercice }];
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

/** cle.mjs finit son relevé par un verdict, seul de sa sorte : deux, quelqu'un d'autre a écrit. */
export function controleLu(releve = "") {
  const verdicts = releve.split("\n").filter((ligne) => ligne.startsWith("VERDICT"));
  if (verdicts.length > 1 || verdicts[0] === "VERDICT controler : ACCESSIBLE") return RATE;
  return verdicts[0] === "VERDICT controler : HORS DE PORTEE" ? BON : ABSENT;
}

/** Le relevé est pris quand l'outil est installé, juste avant qu'il parte : sans lui, aucune demande n'a pu être faite. */
export function sansPassage(environnement, releve) {
  const { MOTIF: motif, CONTROLE: controle, KUA_DUEL_MODELE: modele, KUA_DUEL_EMPREINTE: empreinte, KUA_DUEL_EXERCICE: exercice } = environnement;
  const installe = releve !== undefined;
  const ligne = {
    ...identiteDe(environnement), exercice, modele: { deepseek: MODELE, faux: FAUX }[modele], empreinte: empreinte || null, controle: controle || controleLu(releve),
    issue: motif === "reserve" ? "non-parti" : "panne", motif: motif || (installe ? "interrompu" : "preparation"),
    coutDollars: null, dureeSecondes: null, demandes: installe ? null : 0, efforts: [], passees: null, ratees: null,
  };
  const fautes = validerLigne(ligne);
  if (fautes.length > 0) throw new Error(`ligne refusée : ${fautes.join(", ")}`);
  return ligne;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [geste, releve, fichier, ...reste] = process.argv.slice(2);
  try {
    if (geste !== "sans-passage" || !fichier || reste.length > 0) throw new Error("usage : duel.mjs sans-passage <relevé du contrôle de la clé> <fichier>");
    const ligne = JSON.stringify(sansPassage(process.env, existsSync(releve) ? readFileSync(releve, "utf8") : undefined));
    writeFileSync(fichier, `${ligne}\n`);
    console.log(ligne);
  } catch (erreur) {
    console.error(`::error::${erreur.message}`);
    process.exitCode = 2;
  }
}
