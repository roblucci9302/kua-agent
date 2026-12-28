#!/usr/bin/env node
// Mesure par des faits si un petit projet TypeScript est bien construit. Rien du projet n'est exécuté.
// Usage : node kua/qualite/mesurer.mjs <projet> [--depart <projet avant le travail>] [--sans-essais] [--json <fichier>]
// Chaque fait : ok true, false, ou null (« pas pu mesurer », avec sa raison). Sortie : 0 tout bon, 1 un défaut, 3 pas tout mesuré.
import { realpathSync, writeFileSync } from "node:fs"
import { basename, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { doubles } from "./faits/doubles.mjs"
import { erreursAvalees } from "./faits/erreurs.mjs"
import { essais } from "./faits/essais.mjs"
import { cercles, codeMort } from "./faits/liens.mjs"
import { secrets } from "./faits/secrets.mjs"
import { fichiersLongs, fonctionsLongues } from "./faits/taille.mjs"
import { types, typesForces } from "./faits/types.mjs"
import { ouvrirProjet } from "./projet.mjs"
import { CHEMINS_MAX, LIGNES_FICHIER_MAX, LIGNES_FONCTION_MAX, PART_DOUBLE_MAX } from "./seuils.mjs"

export const FAITS = [
  { id: "types", nom: "Le code passe la vérification des types", seuil: 0, chercher: types },
  { id: "types-forces", nom: "Le code ne force pas la main au vérificateur de types", seuil: 0, chercher: typesForces },
  { id: "fonctions-longues", nom: "Chaque fonction reste courte et facile à suivre", seuil: `${LIGNES_FONCTION_MAX} lignes, ${CHEMINS_MAX} chemins`, chercher: fonctionsLongues },
  { id: "fichiers-longs", nom: "Chaque fichier reste d'une taille raisonnable", seuil: `${LIGNES_FICHIER_MAX} lignes`, chercher: fichiersLongs },
  { id: "doubles", nom: "Le code n'est pas recopié à plusieurs endroits", seuil: `${PART_DOUBLE_MAX} %`, chercher: doubles },
  { id: "cercles", nom: "Les fichiers ne dépendent pas les uns des autres en rond", seuil: 0, chercher: cercles },
  { id: "erreurs-avalees", nom: "Aucune erreur n'est passée sous silence", seuil: 0, chercher: erreursAvalees },
  { id: "secrets", nom: "Aucun mot de passe ni clé n'est écrit dans le code", seuil: 0, chercher: secrets },
  { id: "code-mort", nom: "Il ne reste pas de code qui ne sert à rien", seuil: 0, chercher: codeMort },
  { id: "essais", nom: "Le projet a des essais qui vérifient un résultat", seuil: 1 },
]

const inconnu = ({ id, nom, seuil }, raison) => ({ id, nom, ok: null, valeur: null, seuil, ou: [], raison })
/** Tous les faits d'un projet qui n'a pas pu être mesuré. */
export const inconnus = (raison) => FAITS.map((fait) => inconnu(fait, raison))
/** Un nom de fichier vient du projet : il ne doit pas fabriquer de ligne dans le journal. */
export const uneLigne = (texte) => String(texte).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ")

/** Un projet qui fait planter sa lecture n'arrête rien : il n'est pas mesuré. */
function ouvrir(dossier) {
  try {
    return ouvrirProjet(dossier)
  } catch (erreur) {
    return { raison: `le projet ne se lit pas (${erreur.code ?? erreur.name})` }
  }
}

/** Retire des constats ceux qui étaient déjà là, un pour un : un second exemplaire ajouté compte. */
function nouveaux(constats, anciens) {
  const reste = new Map()
  for (const { cle } of anciens) reste.set(cle, (reste.get(cle) ?? 0) + 1)
  return constats.filter(({ cle }) => {
    const deja = reste.get(cle) ?? 0
    reste.set(cle, deja - 1)
    return deja <= 0
  })
}

function juger(fait, projet, depart, sansEssais) {
  const { id, nom, seuil, chercher } = fait
  if (id === "essais") {
    return sansEssais ? inconnu(fait, "la demande ne voulait pas d'essais") : { id, nom, seuil, ...essais(projet, depart) }
  }
  const trouve = chercher(projet)
  if (trouve.raison) return inconnu(fait, trouve.raison)
  // Un projet de départ sans TypeScript n'avait aucun défaut de code ; un secret, lui, peut être dans n'importe quel fichier.
  const comparable = depart && (depart.programme || id === "secrets")
  const constats = nouveaux(trouve.constats, comparable ? (chercher(depart).constats ?? []) : [])
  // La part en double n'a de sens que s'il reste un double nouveau.
  const valeur = trouve.valeur === undefined ? constats.length : constats.length ? trouve.valeur : 0
  return { id, nom, ok: constats.length === 0, valeur, seuil, ou: [...new Set(constats.flatMap(({ ou }) => ou))] }
}

/** Un fait qui plante n'est pas réussi : il n'a pas été mesuré. */
function essayer(fait, ...reste) {
  try {
    return juger(fait, ...reste)
  } catch (erreur) {
    return inconnu(fait, `la mesure a échoué (${erreur.name})`)
  }
}

export function mesurer(dossier, { depart, sansEssais = false } = {}) {
  const projet = ouvrir(dossier)
  const avant = depart === undefined ? undefined : ouvrir(depart)
  let raison = projet.raison
  if (!raison && projet.illisible) raison = `le compilateur ne sait pas lire ${projet.illisible}`
  // Sans le départ demandé, les anciens défauts seraient comptés comme ceux de l'IA.
  if (!raison && avant && !avant.racine) raison = "le projet de départ n'existe pas ou ne se lit pas"
  const faits = raison ? inconnus(raison) : FAITS.map((fait) => essayer(fait, projet, avant, sansEssais))
  return { projet: basename(resolve(dossier)), faits }
}

export const codeDe = (faits) => (faits.some(({ ok }) => ok === false) ? 1 : faits.every(({ ok }) => ok === true) ? 0 : 3)

const ligne = ({ nom, ok, ou, raison }) =>
  `${ok === true ? "bon    " : ok === false ? "défaut " : "inconnu"} ${nom}${raison ? ` (${raison})` : ""}${ou.length ? ` : ${ou.join(", ")}` : ""}`

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { depart: { type: "string" }, json: { type: "string" }, "sans-essais": { type: "boolean" } },
  })
  if (positionals.length !== 1) {
    console.error("Usage : node mesurer.mjs <projet> [--depart <projet>] [--sans-essais] [--json <fichier>]")
    process.exit(2)
  }
  const mesure = mesurer(positionals[0], { depart: values.depart, sansEssais: values["sans-essais"] })
  if (values.json) writeFileSync(values.json, JSON.stringify(mesure, null, 2))
  console.log(mesure.faits.map((fait) => uneLigne(ligne(fait))).join("\n"))
  process.exitCode = codeDe(mesure.faits)
}
