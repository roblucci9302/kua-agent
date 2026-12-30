#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Fausse IA, à 0 $, dans les deux formats des vraies : messages
// d'Anthropic et chat/completions, en JSON. Elle reconnaît le trou au code reçu, et répond selon son rang : tout le compte rendu
// est donc connu d'avance (verifier-faux.mjs). Elle refuse une demande qui ne borne pas la sortie, qui ne coupe pas la réflexion, ou,
// pour une IA que la table dit sans réflexion, qui en parle.
// Le message reçu doit être, au signe près, celui de la forme et du jeu attendus : une autre forme ou une autre taille est refusée.
// Usage : node fausse-ia.mjs <port> <cinquante | taille> <forme>   (127.0.0.1 seulement)
import { createServer } from "node:http"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { TABLE_DU_BANC } from "../vrai-modele/lancement.mjs"
import { choisirTrous } from "./fenetre/jeu.mjs"
import { lireTrous } from "./trous.mjs"

const SORTES = ["bonne", "bonne", "mauvaise", "vide", "panne"]
/** Ce que rend la fausse IA au trou de ce rang, dans l'ordre de lireTrous. */
export const sorteDe = (rang) => SORTES[rang % SORTES.length]
export const STATUT_PANNE = 500
export const JETONS = { entree: 1_000, sortie: 10 }
/** Le coût en dollars qu'un intermédiaire écrit dans sa réponse. */
export const COUT_ECRIT = 0.000015
/** Celle que demande le moteur (packages/opencode/src/kua/completion.ts, JETONS_MAX). */
const SORTIE_MAX = 128
/** Lu par kua/vrai-modele/credit.mjs, comme chez OpenRouter. */
const CREDIT = { data: { limit: 10.7, limit_remaining: 9, limit_reset: null } }

const texteDe = (contenu) => (typeof contenu === "string" ? contenu : (contenu ?? []).map((bloc) => bloc.text ?? "").join(""))
const MENTIONS_DE_REFLEXION = ["reasoning", "reasoning_effort", "include_reasoning", "thinking", "thinking_budget", "enable_thinking"]
/** Coupée ; ou, pour une IA sans réflexion, pas un mot d'elle. Un modèle que la table ne connaît pas doit la couper. */
const reflexionAttendue = (corps, chat) => {
  const modele = TABLE_DU_BANC.find(({ id }) => id === corps.model)
  if (modele && !modele.reflexion) return !MENTIONS_DE_REFLEXION.some((champ) => champ in corps)
  return chat ? corps.reasoning?.enabled === false || corps.reasoning?.effort === "none" : corps.thinking?.type === "disabled"
}

const enMessages = (texte) => ({
  id: "m",
  type: "message",
  role: "assistant",
  model: "m",
  content: [{ type: "text", text: texte }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: JETONS.entree, output_tokens: JETONS.sortie },
})
const enChat = (texte) => ({
  id: "c",
  object: "chat.completion",
  created: 1,
  model: "m",
  choices: [{ index: 0, message: { role: "assistant", content: texte }, finish_reason: "stop" }],
  usage: { prompt_tokens: JETONS.entree, completion_tokens: JETONS.sortie, cost: COUT_ECRIT },
})

/** Ce que chaque forme montre après l'en-tête, réécrit ici à part du moteur (packages/opencode/src/kua/completion.ts) ; `b` : la balise. */
const MONTRE = {
  actuelle: ({ debut, fin }, b) => `${debut}${b}${fin}`,
  rappel: ({ debut, fin }, b) => `${debut}${b}${fin}\n${b} the line of the cursor, again:\n${debut.split("\n").at(-1)}`,
  retournee: ({ debut, fin }, b) => `${b} after the cursor:\n${fin}\n${b} before the cursor:\n${debut}`,
}
export const FORMES = Object.keys(MONTRE)
const reconnait = (recu, forme) => {
  // Le code d'un trou peut écrire une balise à lui : toutes sont essayées.
  const balises = new Set(recu.match(/<<curseur-[0-9a-f]+>>/g))
  return (t) => [...balises].some((b) => recu === `File: ${JSON.stringify(t.chemin)}\nLanguage: ${t.langue}\n\n${MONTRE[forme](t, b)}`)
}

export function creerFausseIA(trous = lireTrous(), forme = "actuelle") {
  if (!FORMES.includes(forme)) throw new Error("forme inconnue")
  return createServer(async (entrante, sortante) => {
    const rendre = (statut, corps) => sortante.writeHead(statut, { "content-type": "application/json" }).end(JSON.stringify(corps))
    const refuser = (statut, message) => rendre(statut, { type: "error", error: { type: "invalid_request_error", message } })
    try {
      const morceaux = []
      for await (const morceau of entrante) morceaux.push(morceau)
      if (entrante.method === "GET" && entrante.url === "/key") return rendre(200, CREDIT)
      const chat = entrante.url === "/chat/completions"
      if (entrante.method !== "POST" || !(chat || entrante.url === "/messages")) return refuser(400, "chemin inconnu")
      const corps = JSON.parse(Buffer.concat(morceaux).toString("utf8"))
      if (corps.stream || corps.max_tokens !== SORTIE_MAX || !reflexionAttendue(corps, chat)) return refuser(400, "réglages inattendus")
      const recu = texteDe(corps.messages.findLast(({ role }) => role === "user")?.content)
      const rang = trous.findIndex(reconnait(recu, forme))
      if (rang < 0) return refuser(400, "trou inconnu")
      const sorte = sorteDe(rang)
      if (sorte === "panne") return refuser(STATUT_PANNE, "panne voulue")
      rendre(200, (chat ? enChat : enMessages)(sorte === "vide" ? "" : trous[rang][sorte]))
    } catch {
      refuser(400, "demande illisible")
    }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  creerFausseIA(choisirTrous(process.argv[3]).trous, process.argv[4]).listen(Number(process.argv[2]), "127.0.0.1", () => console.log("fausse IA prete"))
