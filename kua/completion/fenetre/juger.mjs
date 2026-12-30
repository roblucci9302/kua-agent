#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Le juge des fenêtres : il compare des textes, et n'exécute rien.
//   « juste »        la première ligne non vide rendue est exactement la fin de ligne du fichier, blancs de bord ignorés ;
//   « faux »         toute autre réponse, vide comprise ;
//   « pas-verifie »  panne annoncée, réponse absente, double ou mal formée.
// Usage : node juger.mjs <reponses.json> <verdicts.json>     Sortie : 0 jugé, 3 pas pu vérifier. Il ne montre que des nombres.
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { empreinteDesTrous } from "../trous.mjs"
import { lireJeu, trousDe } from "./jeu.mjs"

const premiereLigne = (texte) => (texte.split("\n").find((ligne) => ligne.trim() !== "") ?? "").trim()

function juger1(trou, siennes) {
  const [une] = siennes
  if (siennes.length !== 1 || une.etat !== "texte" || typeof une.texte !== "string") return "pas-verifie"
  return premiereLigne(une.texte) === trou.bonne.trim() ? "juste" : "faux"
}

/** Une ligne par trou, dans l'ordre des trous : { id, verdict }. */
export const juger = (reponses, trous) => trous.map((trou) => ({ id: trou.id, verdict: juger1(trou, reponses.filter((une) => une?.id === trou.id)) }))

/** Les verdicts d'un compte rendu de demander.mjs ; lève s'il ne parle pas de ce jeu, ou d'aucune de ses tailles. */
export function jugerPassage({ taille, trous: empreinte, demandes }, jeu = lireJeu().trous) {
  if (empreinte !== empreinteDesTrous(jeu)) throw new Error("réponses à un autre jeu que celui d'ici")
  return juger(demandes, trousDe(taille, jeu))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [entree, sortie] = process.argv.slice(2)
  try {
    const verdicts = jugerPassage(JSON.parse(readFileSync(entree, "utf8")))
    writeFileSync(sortie, `${JSON.stringify(verdicts, null, 2)}\n`)
    console.log(`${verdicts.length} trous comparés, ${verdicts.filter(({ verdict }) => verdict === "pas-verifie").length} pas pu vérifier`)
  } catch (erreur) {
    // Une erreur de lecture recopierait un morceau de réponse.
    console.error(`::error::Juge des fenetres, pas pu verifier : ${erreur instanceof SyntaxError ? "fichier illisible" : erreur.message}`)
    process.exitCode = 3
  }
}
