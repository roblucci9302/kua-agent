#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Le mode gratuit des fenêtres. La fausse IA ne répond qu'à la fenêtre qu'elle
// attend, au signe près : un compte rendu exact prouve que la taille et la forme demandées sont celles qui arrivent chez elle, pour les 200 trous. Des
// comptes rendus abîmés doivent d'abord être refusés.
// Usage : node verifier-faux.mjs <dossier>   avec <dossier>/<forme>/<taille>/{reponses,verdicts}.json     Sortie : 0 exact, 1 non.
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { empreinteDesTrous } from "../trous.mjs"
import { FORMES } from "../fausse-ia.mjs"
import { ABIMES, VERDICTS, attenduDe, ecarts } from "../verifier-faux.mjs"
import { TAILLES, lireJeu, trousDe } from "./jeu.mjs"

const IMITEE = "haiku"
const JEU = lireJeu().trous
const EMPREINTE = empreinteDesTrous(JEU)
/** Rien de rendu n'est pas la fin de la ligne. */
const attenduA = (taille) => attenduDe(IMITEE, trousDe(taille, JEU), { ...VERDICTS, vide: "faux" })

/** Les réponses exactes du faux à cette taille : pour les essais. */
export const reponsesDuFaux = (taille, forme = "actuelle") => ({
  run: "12",
  commit: "c",
  modele: IMITEE,
  trous: EMPREINTE,
  taille,
  forme,
  genre: "faux",
  moteur: "0".repeat(64),
  comptesJustes: true,
  demandes: attenduA(taille).map(({ verdict: _, ...une }) => ({ ...une, ms: 20, dureeMs: 5 })),
})

function ecartsA(taille, forme, { reponses, verdicts }) {
  const vus = ecarts(IMITEE, reponses, verdicts, trousDe(taille, JEU), { attendu: attenduA(taille), empreinte: EMPREINTE, forme })
  if (reponses.taille !== taille || reponses.genre !== "faux") vus.push("taille ou genre d'un autre lancement")
  if (!/^[0-9a-f]{64}$/.test(reponses.moteur)) vus.push("moteur sans empreinte")
  return vus
}

const AUTRE_TAILLE = { "une autre taille": ({ reponses }) => (reponses.taille = "4000+1500") }

export function verifier(lire) {
  const fautes = []
  for (const [taille, forme] of Object.keys(TAILLES).flatMap((une) => FORMES.map((forme) => [une, forme]))) {
    const recu = lire(taille, forme)
    for (const [quoi, abimer] of Object.entries({ ...ABIMES, ...AUTRE_TAILLE })) {
      const copie = structuredClone(recu)
      abimer(copie)
      if (ecartsA(taille, forme, copie).length === 0) fautes.push(`${taille}, ${forme} : témoin non vu, ${quoi}`)
    }
    fautes.push(...ecartsA(taille, forme, recu).map((ecart) => `${taille}, ${forme} : ${ecart}`))
  }
  return fautes
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lireJson = (...chemin) => JSON.parse(readFileSync(join(process.argv[2], ...chemin), "utf8"))
  const fautes = verifier((taille, forme) => ({ reponses: lireJson(forme, taille, "reponses.json"), verdicts: lireJson(forme, taille, "verdicts.json") }))
  for (const faute of fautes.slice(0, 20)) console.log(`::error::${faute}`)
  if (fautes.length > 0) process.exitCode = 1
  else console.log(`(pass) mesure fenetres : ${JEU.length} demandes par taille (${Object.keys(TAILLES).join(", ")}) et par forme (${FORMES.join(", ")}), la fenêtre reçue est celle demandée`)
}
