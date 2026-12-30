#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Avec la fausse IA, tout est connu d'avance : verdict, statut, jetons et
// coût de chaque demande. Compare le compte rendu de chaque chemin à cet attendu, après avoir vu refuser des comptes rendus abîmés.
// Usage : node verifier-faux.mjs <dossier>   avec <dossier>/<chemin>/{reponses,verdicts}.json     Sortie : 0 exact, 1 non.
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { coutReel } from "../passerelle/prix.ts"
import { choisir } from "../vrai-modele/lancement.mjs"
import { COUT_ECRIT, FORMES, JETONS, STATUT_PANNE, sorteDe } from "./fausse-ia.mjs"
import { resumer } from "./resumer.mjs"
import { rassembler } from "./tableau.mjs"
import { empreinteDesTrous, lireTrous } from "./trous.mjs"

/** Les IA imitées, une par chemin : le format d'Anthropic, puis chat avec ses deux façons de couper la réflexion, puis une IA sans réflexion. */
export const IMITEES = ["haiku", "luna", "qwen-flash", "codestral"]
/** Chacune dans la forme actuelle, puis haiku dans les autres. */
export const CHEMINS = [
  ...IMITEES.map((nom) => ({ dossier: nom, nom, forme: "actuelle" })),
  ...FORMES.filter((forme) => forme !== "actuelle").map((forme) => ({ dossier: `haiku-${forme}`, nom: "haiku", forme })),
]
export const VERDICTS = { bonne: "juste", mauvaise: "faux", vide: "rien", panne: "pas-verifie" }
const USAGE = { entree: JETONS.entree, cacheLecture: 0, cacheEcriture: 0, cacheEcritureLongue: 0, sortie: JETONS.sortie }

export function attenduDe(nom, trous, verdicts = VERDICTS) {
  const { modele } = choisir(nom)
  const nanodollars = modele.fournisseur === "openrouter" ? Math.round(COUT_ECRIT * 1e9) : coutReel(modele, USAGE)
  return trous.map((trou, rang) => {
    const sorte = sorteDe(rang)
    const commun = { id: trou.id, verdict: verdicts[sorte], refaite: false, lignes: 1 }
    if (sorte === "panne") return { ...commun, etat: "panne", texte: "", motif: "refus", statut: 502, fournisseur: STATUT_PANNE, usage: null, nanodollars: null }
    return { ...commun, etat: "texte", texte: sorte === "vide" ? "" : trou[sorte], motif: null, statut: 200, fournisseur: null, usage: USAGE, nanodollars }
  })
}

const egaux = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Ce qui s'écarte de l'attendu, en noms de champs et de trous ; vide si le compte rendu est exact. Les fenêtres ont leurs verdicts et leur empreinte. */
export function ecarts(nom, reponses, verdicts, trous, { attendu = attenduDe(nom, trous), empreinte = empreinteDesTrous(trous), forme = "actuelle" } = {}) {
  let lignes
  try {
    lignes = rassembler(reponses, verdicts)
  } catch (erreur) {
    return [erreur.message]
  }
  if (lignes.length !== attendu.length) return [`${lignes.length} demandes au lieu de ${attendu.length}`]
  const vus = []
  if (reponses.modele !== nom || reponses.trous !== empreinte) vus.push("modèle ou trous d'un autre lancement")
  if (reponses.forme !== forme) vus.push("forme d'un autre lancement")
  for (const [rang, { verdict, ...champs }] of attendu.entries()) {
    const recue = reponses.demandes[rang]
    if (verdicts[rang].verdict !== verdict) vus.push(`${champs.id} verdict`)
    for (const [champ, valeur] of Object.entries(champs)) if (!egaux(recue[champ], valeur)) vus.push(`${champs.id} ${champ}`)
    if (![recue.ms, recue.dureeMs].every((duree) => Number.isInteger(duree) && duree >= 0)) vus.push(`${champs.id} durée`)
  }
  const compter = (lues) => ({ ...resumer(lues), medianeMs: 0, neuviemeDecileMs: 0, sous500: 0 })
  if (!egaux(compter(lignes), compter(attendu.map((une) => ({ ...une, ms: 0 }))))) vus.push("résumé")
  return vus
}

/** Des comptes rendus abîmés : chacun doit être refusé, sinon « exact » ne voudrait rien dire. */
export const ABIMES = {
  "un verdict changé": ({ verdicts }) => (verdicts[0].verdict = "faux"),
  "un coût changé": ({ reponses }) => (reponses.demandes[0].nanodollars += 1),
  "une panne prise pour une réponse vide": ({ reponses, verdicts }) => {
    const rang = verdicts.findIndex(({ verdict }) => verdict === "pas-verifie")
    Object.assign(reponses.demandes[rang], { etat: "texte" })
    verdicts[rang].verdict = "rien"
  },
  "une demande perdue": ({ reponses, verdicts }) => [reponses.demandes, verdicts].map((liste) => liste.pop()),
  "une autre forme": ({ reponses }) => (reponses.forme = "autre"),
  "des comptes faux": ({ reponses }) => (reponses.comptesJustes = false),
}

export function verifier(lire, trous = lireTrous()) {
  const fautes = []
  for (const { dossier, nom, forme } of CHEMINS) {
    for (const [quoi, abimer] of Object.entries(ABIMES)) {
      const copie = structuredClone(lire(dossier))
      abimer(copie)
      if (ecarts(nom, copie.reponses, copie.verdicts, trous, { forme }).length === 0) fautes.push(`${dossier} : témoin non vu, ${quoi}`)
    }
    const { reponses, verdicts } = lire(dossier)
    fautes.push(...ecarts(nom, reponses, verdicts, trous, { forme }).map((ecart) => `${dossier} : ${ecart}`))
  }
  return fautes
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lireJson = (dossier, fichier) => JSON.parse(readFileSync(join(process.argv[2], dossier, fichier), "utf8"))
  const trous = lireTrous()
  const fautes = verifier((dossier) => ({ reponses: lireJson(dossier, "reponses.json"), verdicts: lireJson(dossier, "verdicts.json") }), trous)
  for (const faute of fautes.slice(0, 20)) console.log(`::error::${faute}`)
  if (fautes.length > 0) process.exitCode = 1
  else {
    console.log(`témoins : ${Object.keys(ABIMES).length} comptes rendus abîmés, tous refusés`)
    console.log(`formes : ${FORMES.join(", ")}, chacune reçue telle quelle par haiku imité`)
    console.log(`(pass) mesure completion : ${trous.length} demandes par chemin (${IMITEES.join(", ")}), compte rendu exact`)
  }
}
