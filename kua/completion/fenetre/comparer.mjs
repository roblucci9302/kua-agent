#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). La règle, écrite avant toute mesure, sur quatre passages de la vraie IA : la
// taille de Kua deux fois, puis les deux plus petites. Seuls comptent les trous jugés dans les quatre.
//   Moins de 190 : pas de verdict. Plus de 8 justes d'écart entre les deux passages identiques : pas pu trancher.
//   Une taille passe si elle a au plus 4 justes de moins que la moyenne des deux. 1500+500 n'est gardée que si 3000+1000 passe aussi.
//   Aucune ne passe : la taille reste.
// Usage : node comparer.mjs <reponses.json> <reponses.json> <reponses.json> <reponses.json>, dans n'importe quel ordre.
// Sortie : 0 tranché, 1 pas pu trancher, 3 pas pu vérifier (passages qui ne vont pas ensemble, ou illisibles). Jamais le texte d'une IA.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { JUGES_MIN, TAILLES } from "./jeu.mjs"
import { jugerPassage } from "./juger.mjs"

const ECART_MAX = 8
const PERTE_MAX = 4
const [ACTUELLE, MOYENNE, PETITE] = Object.keys(TAILLES)
const ORDRE = [ACTUELLE, ACTUELLE, MOYENNE, PETITE]

const memes = (passages, champ) => passages.every((un) => typeof un[champ] === "string" && un[champ] === passages[0][champ])

/** Quatre passages qu'on peut comparer, rangés dans l'ordre de la règle ; lève sinon. */
function ranger(passages) {
  const exiger = (condition, raison) => {
    if (!condition) throw new Error(raison)
  }
  const ranges = ORDRE.map((taille, rang) => passages.filter((un) => un.taille === taille)[rang === 1 ? 1 : 0])
  exiger(passages.length === ORDRE.length && ranges.every(Boolean) && new Set(ranges).size === ORDRE.length, `il faut quatre passages : ${ORDRE.join(", ")}`)
  exiger(ranges.every(({ genre }) => genre === "vrai"), "un passage ne vient pas d'une vraie IA")
  exiger(ranges.every(({ modele }) => modele === "haiku"), "un passage n'est pas de haiku")
  exiger(memes(ranges, "commit"), "passages de commits différents")
  exiger(memes(ranges, "forme"), "passages de formes différentes, ou non dites")
  exiger(memes(ranges, "trous"), "passages sur des jeux de trous différents")
  exiger(memes(ranges, "moteur"), "passages de moteurs différents")
  exiger(new Set(ranges.map(({ run }) => run)).size === ORDRE.length, "deux passages du même lancement")
  exiger(ranges.every(({ comptesJustes }) => comptesJustes === true), "comptes faux : le journal de la passerelle et les demandes ne tombent pas juste")
  return ranges
}

/** Le total payé, au tarif de notre table, sur les demandes dont le fabricant a rendu les jetons. */
function coutDe({ taille, run, demandes }) {
  const connus = demandes.map(({ nanodollars }) => nanodollars).filter(Number.isFinite)
  return { taille, run, nanodollars: connus.reduce((somme, cout) => somme + cout, 0), connus: connus.length, demandes: demandes.length }
}

export function comparer(passages) {
  const ranges = ranger(passages)
  const verdicts = ranges.map((passage) => jugerPassage(passage))
  const partout = verdicts[0].map((_, rang) => verdicts.every((siens) => siens[rang].verdict !== "pas-verifie"))
  const communs = partout.filter(Boolean).length
  const [premier, second, moyenne, petite] = verdicts.map((siens) => siens.filter(({ verdict }, rang) => partout[rang] && verdict === "juste").length)
  const commun = { communs, justes: { [ACTUELLE]: [premier, second], [MOYENNE]: [moyenne], [PETITE]: [petite] }, couts: ranges.map(coutDe) }
  if (communs < JUGES_MIN) return { ...commun, tranche: false, raison: `${communs} trous jugés dans les quatre passages, il en faut ${JUGES_MIN}` }
  if (Math.abs(premier - second) > ECART_MAX) return { ...commun, tranche: false, raison: `${Math.abs(premier - second)} justes d'écart entre les deux passages identiques, ${ECART_MAX} au plus` }
  const passe = (justes) => (premier + second) / 2 - justes <= PERTE_MAX
  const garde = !passe(moyenne) ? ACTUELLE : passe(petite) ? PETITE : MOYENNE
  return { ...commun, tranche: true, garde }
}

const enDollars = (nanodollars) => `${(nanodollars / 1e9).toFixed(4).replace(".", ",")} $`

function montrer({ communs, justes, couts, tranche, raison, garde }) {
  console.log(`Trous jugés dans les quatre passages : ${communs}`)
  for (const [taille, siens] of Object.entries(justes)) console.log(`${taille} : ${siens.join(" et ")} justes`)
  for (const { taille, run, nanodollars, connus, demandes } of couts) console.log(`${taille}, run ${run} : ${enDollars(nanodollars)} en tout, coût connu pour ${connus} demandes sur ${demandes}`)
  console.log(tranche ? `VERDICT : garder ${garde}` : `VERDICT : pas pu trancher, ${raison}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const compare = comparer(process.argv.slice(2).map((chemin) => JSON.parse(readFileSync(chemin, "utf8"))))
    montrer(compare)
    process.exitCode = compare.tranche ? 0 : 1
  } catch (erreur) {
    // Une erreur de lecture recopierait un morceau de réponse.
    console.error(`::error::Comparaison des fenetres, pas pu verifier : ${erreur instanceof SyntaxError ? "fichier illisible" : erreur.message}`)
    process.exitCode = 3
  }
}
