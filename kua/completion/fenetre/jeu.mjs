// kua_change: fichier propre à Kua (mesure de la complétion). Le jeu des fenêtres : 200 trous figés dans jeu.jsonl, à part des cinquante de
// trous/. Il répond à une seule question : combien de texte envoyer autour du curseur. Module pur.
// jeu.jsonl : une ligne pour l'origine (commits, graine, comptes du tirage), puis une par trou :
//   id, chemin, empreinte (sha256 du fichier), position (du curseur, en signes), langue, reponse (la fin de la ligne), et le texte utile :
//   debut (6 000 signes avant), fin (2 000 après la réponse). Écrit par tirer.mjs, jamais à la main.
import { readFileSync } from "node:fs"

import { empreinteDesTrous, lireTrous } from "../trous.mjs"

export const JEU = new URL("./jeu.jsonl", import.meta.url)
/** En signes, au plus près du curseur. La première est celle de Kua (packages/opencode/src/kua/completion.ts). */
export const TAILLES = {
  "6000+2000": { avant: 6_000, apres: 2_000 },
  "3000+1000": { avant: 3_000, apres: 1_000 },
  "1500+500": { avant: 1_500, apres: 500 },
}
export const ENTIERE = TAILLES["6000+2000"]
/** Trous jugés dans les quatre passages, sans quoi il n'y a pas de verdict. */
export const JUGES_MIN = 190
/** Ce que la fausse IA rend quand elle se trompe. */
const MAUVAISE = "autreChose(quiNestPasLa)"

export function lireJeu() {
  const [origine, ...trous] = readFileSync(JEU, "utf8").trimEnd().split("\n").map((ligne) => JSON.parse(ligne))
  return { origine, trous }
}

/** Les trous, raccourcis à cette taille, dans la forme de lireTrous. */
export function trousDe(taille, trous = lireJeu().trous) {
  if (!Object.hasOwn(TAILLES, taille)) throw new Error("taille inconnue")
  const { avant, apres } = TAILLES[taille]
  return trous.map(({ id, chemin, langue, debut, fin, reponse }) => ({ id, chemin, langue, debut: debut.slice(-avant), fin: fin.slice(0, apres), bonne: reponse, mauvaise: MAUVAISE }))
}

/** « cinquante », ou une taille. L'empreinte est celle du jeu entier : la même pour les trois tailles. `entete` : ce qu'en dit le compte rendu. */
export function choisirTrous(taille) {
  if (taille === "cinquante") return { trous: lireTrous(), empreinte: empreinteDesTrous(), entete: {} }
  const { trous } = lireJeu()
  return { trous: trousDe(taille, trous), empreinte: empreinteDesTrous(trous), entete: { taille } }
}
