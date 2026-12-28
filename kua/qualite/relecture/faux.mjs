// Fausse IA relectrice, sans réseau ni dépense : elle répond comme le fournisseur, dans le format de la demande reçue. Pour les
// essais, et pour jouer tout le parcours avec « faux ».
import { QUESTIONS } from "./grille.mjs"

const ARRETS_ANTHROPIC = { fin: "end_turn", coupee: "max_tokens", refus: "refusal" }
const ARRETS_CHAT = { fin: "stop", coupee: "length", refus: "content_filter" }
const JETONS_LUS = 1_000
const CREDIT = { data: { limit: 5, limit_remaining: 5, limit_reset: null } }

/** Les fichiers montrés : [{ projet: "A" ou "B", fichier }]. */
const fichiersMontres = (message) =>
  message.split(/^\[[0-9a-f]{32} début du projet (?=[AB]\]$)/m).slice(1).flatMap((montre) =>
    [...montre.matchAll(/^\[[0-9a-f]{32} fichier \d+\]\nchemin\| (.+)$/gm)].map(([, fichier]) => ({ projet: montre[0], fichier })))

/** Une réponse à toute la grille ; `choisir(question)` rend { choix, projet, fichier, ligne, raison }. */
export const repondreATout = (choisir) => JSON.stringify({ reponses: QUESTIONS.map(({ id }) => ({ question: id, ...choisir(id) })) })

/** Le même avis partout, avec une vraie preuve : la première ligne d'un fichier du projet choisi. */
export function choisirPartout(recu, choix) {
  const { projet, fichier } = recu.fichiers.find((un) => un.projet === (choix === "egal" ? "A" : choix))
  return { texte: repondreATout(() => ({ choix, projet, fichier, ligne: 1, raison: "avis de la fausse relectrice" })) }
}

/** Préfère le projet découpé en plus de fichiers : assez pour départager les deux témoins. */
export function prefererLePlusDecoupe(recu) {
  const [a, b] = ["A", "B"].map((nom) => recu.fichiers.filter(({ projet }) => projet === nom).length)
  return choisirPartout(recu, a === b ? "egal" : a > b ? "A" : "B")
}

/**
 * `repondre(recu, rang)` rend { texte, arret: "fin" | "coupee" | "refus", statut, sortie }. `recus` garde chaque demande partie.
 * `appeler` remplace `fetch`.
 */
export function creerFaux(repondre = prefererLePlusDecoupe) {
  const recus = []
  const appeler = async (adresse, { body, headers }) => {
    if (adresse.endsWith("/key")) return Response.json(CREDIT)
    const corps = JSON.parse(body)
    const message = corps.messages.at(-1).content
    const recu = { adresse, corps, headers, message, consigne: corps.system ?? corps.messages[0].content, fichiers: fichiersMontres(message) }
    recus.push(recu)
    const { texte = "", arret = "fin", statut = 200, sortie = 500 } = await repondre(recu, recus.length)
    if (statut !== 200) return Response.json({ error: { type: "api_error", message: "panne" } }, { status: statut })
    if (adresse.endsWith("/messages")) {
      const usage = { input_tokens: JETONS_LUS, output_tokens: sortie }
      return Response.json({ type: "message", content: [{ type: "text", text: texte }], stop_reason: ARRETS_ANTHROPIC[arret] ?? arret, usage })
    }
    const usage = { prompt_tokens: JETONS_LUS, completion_tokens: sortie, cost: 0.002 }
    return Response.json({ choices: [{ index: 0, message: { role: "assistant", content: texte }, finish_reason: ARRETS_CHAT[arret] ?? arret }], usage })
  }
  return { appeler, recus }
}
