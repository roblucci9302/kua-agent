#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Le tableau d'une IA : ses réponses (demander.mjs) et leurs verdicts
// (juger.mjs), résumés. La même ligne est recalculée hors de ce dépôt, depuis les fichiers déposés : les deux doivent être identiques.
// Usage : node tableau.mjs <reponses.json> <verdicts.json>     Sortie : 0 rendu, 3 pas pu vérifier.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { JUGES_MIN as JUGES_MIN_FENETRES } from "./fenetre/jeu.mjs"
import { JUGES_MIN, resumer } from "./resumer.mjs"

const VERDICTS = ["juste", "faux", "rien", "pas-verifie"]
export const DEMANDES_PAR_JOUR = 2_000
export const ENTETE = [
  "| IA | run | juste | faux | rien | pas pu vérifier | médiane (ms) | neuvième décile (ms) | sous 500 ms | coût moyen par demande ($) | 2 000 demandes ($, calcul) |",
  "|---|---|---|---|---|---|---|---|---|---|---|",
].join("\n")

/** Une ligne par demande, pour resumer.mjs ; lève si réponses et verdicts ne vont pas ensemble, ou si les comptes sont faux. */
export function rassembler(reponses, verdicts) {
  if (reponses.comptesJustes !== true) throw new Error("le journal de la passerelle et les demandes ne tombent pas juste")
  const { demandes } = reponses
  if (demandes.length === 0 || demandes.length !== verdicts.length) throw new Error("réponses et verdicts en nombres différents")
  return demandes.map(({ id, ms, nanodollars }, rang) => {
    if (verdicts[rang].id !== id || !VERDICTS.includes(verdicts[rang].verdict)) throw new Error(`verdict inattendu au rang ${rang}`)
    return { verdict: verdicts[rang].verdict, ms, nanodollars }
  })
}

/** `unites` : la plus petite unité montrée, entière ; `decimales` : combien il y en a dans un dollar, en puissance de dix. */
const enDollars = (unites, decimales) => {
  const chiffres = String(unites).padStart(decimales + 1, "0")
  return `${chiffres.slice(0, -decimales)},${chiffres.slice(-decimales)}`
}
const nombre = (valeur) => (valeur === null ? "aucun" : String(valeur).replace(".", ","))

export function ligneDe({ modele, run }, resume) {
  const cout = resume.coutMoyenNanodollars
  const couts = cout === null ? ["aucun", "aucun"] : [enDollars(Math.round(cout / 1e3), 6), enDollars(Math.round((cout * DEMANDES_PAR_JOUR) / 1e7), 2)]
  const { juste, faux, rien, pasVerifie, medianeMs, neuviemeDecileMs, sous500 } = resume
  return `| ${[modele, run, juste, faux, rien, pasVerifie, nombre(medianeMs), nombre(neuviemeDecileMs), sous500, ...couts].join(" | ")} |`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [reponses, verdicts] = process.argv.slice(2, 4).map((chemin) => JSON.parse(readFileSync(chemin, "utf8")))
    const { modele, run, taille, forme } = reponses
    const resume = resumer(rassembler(reponses, verdicts), taille ? JUGES_MIN_FENETRES : JUGES_MIN)
    console.log(`${ENTETE}\n${ligneDe({ modele: [modele, taille, forme !== "actuelle" && forme].filter(Boolean).join(" "), run }, resume)}\n`)
    const moteur = resumer(reponses.demandes.map(({ dureeMs }, rang) => ({ verdict: verdicts[rang].verdict, ms: dureeMs })))
    console.log(`Vu de la passerelle : médiane ${nombre(moteur.medianeMs)} ms, neuvième décile ${nombre(moteur.neuviemeDecileMs)} ms ; le reste est la part du moteur.`)
    if (resume.coutsConnus < resume.juges) console.log(`::warning::Coût connu pour ${resume.coutsConnus} trous jugés sur ${resume.juges} ; la moyenne ne porte que sur eux.`)
    console.log(`Trous jugés : ${resume.juges}${resume.avis === "assez" ? "" : ", pas assez : aucun verdict sur cette IA"}. Une journée de ${DEMANDES_PAR_JOUR} demandes est un calcul, pas une mesure.`)
  } catch (erreur) {
    // Une erreur de lecture recopierait un morceau de réponse.
    console.error(`::error::Pas pu verifier : ${erreur instanceof SyntaxError ? "fichier illisible" : erreur.message}`)
    process.exitCode = 3
  }
}
