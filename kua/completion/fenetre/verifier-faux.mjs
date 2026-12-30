#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Le mode gratuit des fenêtres. La fausse IA ne répond qu'à la fenêtre qu'elle
// attend, au signe près : un compte rendu exact prouve que la taille demandée est celle qui arrive chez elle, pour les 200 trous. Des
// comptes rendus abîmés doivent d'abord être refusés.
// Usage : node verifier-faux.mjs <dossier>   avec <dossier>/<taille>/{reponses,verdicts}.json     Sortie : 0 exact, 1 non.
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { empreinteDesTrous } from "../trous.mjs"
import { ABIMES, VERDICTS, attenduDe, ecarts } from "../verifier-faux.mjs"
import { TAILLES, lireJeu, trousDe } from "./jeu.mjs"

const IMITEE = "haiku"
const JEU = lireJeu().trous
const EMPREINTE = empreinteDesTrous(JEU)
/** Rien de rendu n'est pas la fin de la ligne. */
const attenduA = (taille) => attenduDe(IMITEE, trousDe(taille, JEU), { ...VERDICTS, vide: "faux" })

/** Les réponses exactes du faux à cette taille : pour les essais. */
export const reponsesDuFaux = (taille) => ({
  run: "12",
  commit: "c",
  modele: IMITEE,
  trous: EMPREINTE,
  taille,
  genre: "faux",
  moteur: "0".repeat(64),
  comptesJustes: true,
  demandes: attenduA(taille).map(({ verdict: _, ...une }) => ({ ...une, ms: 20, dureeMs: 5 })),
})

function ecartsA(taille, { reponses, verdicts }) {
  const vus = ecarts(IMITEE, reponses, verdicts, trousDe(taille, JEU), { attendu: attenduA(taille), empreinte: EMPREINTE })
  if (reponses.taille !== taille || reponses.genre !== "faux") vus.push("taille ou genre d'un autre lancement")
  if (!/^[0-9a-f]{64}$/.test(reponses.moteur)) vus.push("moteur sans empreinte")
  return vus
}

const AUTRE_TAILLE = { "une autre taille": ({ reponses }) => (reponses.taille = "4000+1500") }

export function verifier(lire) {
  const fautes = []
  for (const taille of Object.keys(TAILLES)) {
    const recu = lire(taille)
    for (const [quoi, abimer] of Object.entries({ ...ABIMES, ...AUTRE_TAILLE })) {
      const copie = structuredClone(recu)
      abimer(copie)
      if (ecartsA(taille, copie).length === 0) fautes.push(`${taille} : témoin non vu, ${quoi}`)
    }
    fautes.push(...ecartsA(taille, recu).map((ecart) => `${taille} : ${ecart}`))
  }
  return fautes
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lireJson = (taille, fichier) => JSON.parse(readFileSync(join(process.argv[2], taille, fichier), "utf8"))
  const fautes = verifier((taille) => ({ reponses: lireJson(taille, "reponses.json"), verdicts: lireJson(taille, "verdicts.json") }))
  for (const faute of fautes.slice(0, 20)) console.log(`::error::${faute}`)
  if (fautes.length > 0) process.exitCode = 1
  else console.log(`(pass) mesure fenetres : ${JEU.length} demandes par taille (${Object.keys(TAILLES).join(", ")}), la fenêtre reçue est celle demandée`)
}
