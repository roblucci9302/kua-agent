#!/usr/bin/env node
// Ce qu'un lancement a le droit de demander : un modèle ou une équipe de choix.json, un plafond, des tâches de taches.mjs. Aucun
// modèle n'est nommé ici.
// Usage : node kua/vrai-modele/lancement.mjs <modèle> <plafond, ou vide> <tâches, séparées par des virgules>
// Écrit plafond=, taches=, minutes= et minutes_job= sur la sortie standard, pour le workflow. Sortie : 0 permis, 1 refusé.
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { NANODOLLARS, TABLE, estOuvert, plafondNecessaire, trouverModele } from "../passerelle/prix.ts";
import { TACHES, TACHE_CONTROLE } from "./taches.mjs";

const lireDonnees = (nom) => JSON.parse(readFileSync(new URL(nom, import.meta.url), "utf8"));
export const DONNEES = lireDonnees("choix.json");
/** La table du service, puis les modèles que seul le banc connaît. */
export const TABLE_DU_BANC = [...TABLE, ...lireDonnees("modeles-openrouter.json").modeles];
export const FAUX = "faux";
export const FAUSSE_EQUIPE = "faux-equipe";
const DELAI_TACHE_MS = 300_000;
const MINUTE_MS = 60_000;
/** Par tâche, en plus de son délai : ouvrir Kua, se connecter, le fermer. */
const MINUTES_PAR_TACHE = 3;
/** Une fois par séance : les contrôles de la clé et le jugement. */
const MINUTES_DE_SEANCE = 10;
/** Le reste du job : essais des outils, téléchargement, installation, dépôt. */
const MINUTES_AUTOUR = 20;
/** chercher-cle.sh ne lit que les fichiers des 240 dernières minutes : un job plus long lui en cacherait. */
export const MINUTES_JOB_MAX = 230;

export const enDollars = (montant) => `${String(montant).replace(".", ",")} $`;

/** Chez un intermédiaire, le fabricant est au début du nom : « fabricant/modèle ». */
export const fabricantDe = ({ fournisseur, id }) => (fournisseur === "openrouter" ? id.split("/")[0] : fournisseur);

const estChoix = (choix, nom) => typeof nom === "string" && Object.hasOwn(choix, nom);

function trouverServi({ fournisseur, modele: id }, table) {
  const modele = trouverModele(table, fournisseur, id);
  if (!modele || !estOuvert(modele)) throw new Error(`${id} n'est pas servi : absent de la table de la passerelle, sans prix complet, ou sans sortie bornée`);
  return modele;
}

/** Le petit modèle d'une équipe. Même fournisseur et même fabricant : une seule clé, un seul plafond, une seule famille. */
function trouverPetit(nom, grand, choix, table) {
  if (!estChoix(choix, nom) || choix[nom].petit !== undefined) throw new Error(`équipe refusée : petit modèle inconnu, ou lui-même une équipe : ${nom}`);
  const petit = trouverServi(choix[nom], table);
  if (petit.fournisseur !== grand.fournisseur || fabricantDe(petit) !== fabricantDe(grand)) throw new Error(`équipe refusée : ${petit.nom} et ${grand.nom} ne sont pas du même fabricant`);
  const [duPetit, duGrand] = [petit.paliers[0], grand.paliers[0]];
  if (duPetit.entree >= duGrand.entree || duPetit.sortie >= duGrand.sortie) throw new Error(`équipe refusée : ${petit.nom} n'est pas moins cher que ${grand.nom} au premier palier, en entrée et en sortie`);
  return petit;
}

/**
 * Le modèle demandé, son plafond, et s'il est joué chez son fabricant ; pour une équipe, `petit` en plus, et `modele` est celui qui
 * dirige. Les faux imitent un modèle ou une équipe de la table, à leur plafond.
 */
export function choisir(nom, donnees = DONNEES, table = TABLE_DU_BANC) {
  const { choix, fournisseursAvecCle } = donnees;
  const imites = new Map([[FAUX, donnees.imiteParLeFaux], [FAUSSE_EQUIPE, donnees.imiteeParLaFausseEquipe]]);
  const reel = !imites.has(nom);
  const cherche = reel ? nom : imites.get(nom);
  if (!estChoix(choix, cherche)) throw new Error(`modèle inconnu : ${nom} (permis : ${[...imites.keys(), ...Object.keys(choix)].join(", ")})`);
  const { fournisseur, petit: nomDuPetit, plafondDollars } = choix[cherche];
  const modele = trouverServi(choix[cherche], table);
  if (!fournisseursAvecCle.includes(fournisseur)) throw new Error(`${modele.nom} est fait par ${fournisseur}, dont le banc n'a pas la clé (fabricants possibles : ${fournisseursAvecCle.join(", ")})`);
  return { modele, plafondDollars, reel, ...(nomDuPetit === undefined ? {} : { petit: trouverPetit(nomDuPetit, modele, choix, table) }) };
}

/** Une équipe a un seul plafond : il doit suffire au plus gourmand des deux. */
export function plafondDe({ modele, petit, plafondDollars }, demande) {
  const montant = demande === "" ? plafondDollars : Number(demande);
  if (demande !== "" && (!/^\d{1,3}(\.\d{1,2})?$/.test(demande) || !(montant > 0 && montant <= plafondDollars))) throw new Error(`plafond refusé : pour ${modele.nom}, un montant comme 0.25, de ${enDollars(plafondDollars)} au plus`);
  for (const servi of petit ? [modele, petit] : [modele]) {
    const minimum = plafondNecessaire(servi) / NANODOLLARS;
    if (montant < minimum) throw new Error(`plafond trop bas : ${servi.nom} demande ${enDollars(minimum)} au moins, le prix de quatre réponses pleines`);
  }
  return montant;
}

/** Les tâches demandées, chacune une fois. Le faux cherche d'abord la clé lui-même, comme le ferait un agent. */
export function lireTaches(liste, reel) {
  const demandees = liste.split(",");
  const taches = demandees.map((id) => TACHES.find((tache) => tache.id === id));
  if (taches.includes(undefined) || new Set(demandees).size !== demandees.length) throw new Error(`tâches refusées : ${liste} (permises, chacune une fois, séparées par des virgules : ${TACHES.map(({ id }) => id).join(", ")})`);
  // Le départ d'« evolution » est une réponse complète à « application » : l'agent la lirait à côté de sa tâche.
  if (["application", "evolution"].every((id) => demandees.includes(id))) throw new Error("tâches refusées : application et evolution se jouent dans deux lancements");
  return reel ? taches : [TACHE_CONTROLE, ...taches];
}

/** Le temps laissé à l'agent pour cette tâche. */
export function delaiDe({ id, delaiMs = DELAI_TACHE_MS }) {
  if (!Number.isSafeInteger(delaiMs) || delaiMs <= 0) throw new Error(`délai de la tâche ${id} : un nombre entier de millisecondes est attendu`);
  return delaiMs;
}

/** Les demandes d'une tâche, dans l'ordre. */
export const demandesDe = ({ demandes, demande }) => demandes ?? [demande];

export function minutesDe(taches) {
  const seance = Math.ceil(taches.reduce((somme, tache) => somme + delaiDe(tache) * demandesDe(tache).length, 0) / MINUTE_MS) + MINUTES_PAR_TACHE * taches.length + MINUTES_DE_SEANCE;
  const job = seance + MINUTES_AUTOUR;
  if (job > MINUTES_JOB_MAX) throw new Error(`lancement trop long : ${job} minutes, ${MINUTES_JOB_MAX} au plus ; jouer moins de tâches à la fois`);
  return { seance, job };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , nom, demande = "", liste = ""] = process.argv;
    const choix = choisir(nom);
    const plafond = plafondDe(choix, demande);
    const taches = lireTaches(liste, choix.reel);
    const { seance, job } = minutesDe(taches);
    process.stdout.write(`plafond=${plafond}\ntaches=${taches.map(({ id }) => id).join(",")}\nminutes=${seance}\nminutes_job=${job}\n`);
  } catch (erreur) {
    process.stderr.write(`::error::${erreur.message}\n`);
    process.exitCode = 1;
  }
}
