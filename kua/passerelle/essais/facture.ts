// Le pire fournisseur : il écrit pour de bon le texte que lira le modèle, par un gabarit publié, et facture un jeton
// par octet de ce texte et par morceau de balise, au prix d'entrée le plus haut, jusqu'à la borne de sortie. Aucune
// formule ni constante de la passerelle ici.
import type { Modele } from "../prix.ts"
import type { NomFournisseur, Objet } from "../types.ts"
import { PIXEL, fluxOctets, formatDe, octets, reponseFlux } from "./outils.ts"
import type { Appel } from "./outils.ts"

// --- Demandes tirées au hasard ----------------------------------------------------------------

export type Hasard = (borne: number) => number

/** Entiers tirés d'une graine : un essai rouge se rejoue à l'identique. */
export function creerHasard(graine: number): Hasard {
  let etat = graine
  return (borne) => {
    etat = (Math.imul(etat, 1_664_525) + 1_013_904_223) >>> 0
    return Math.floor((etat / 2 ** 32) * borne)
  }
}

/**
 * Lettres, chiffres, symboles et échappements, chinois, dessins ; une note que la normalisation NFC allonge ; des
 * accents qui se posent sur la lettre d'un échappement JSON (`\r`) et non sur le retour chariot lui-même.
 */
const ALPHABETS = [
  ..."qZxkw|0123456789|{}[]();\"\\\n\t<|漢字仮名|🙂🚀".split("|").map((texte) => [...texte]),
  ["\u{1D160}"],
  ["\r\u0323\u0304", "\r\u0323\u0304", "\r\u0323\u0304", "\u{1D160}"],
]

function tirerTexte(hasard: Hasard, longueur: number): string {
  const alphabet = ALPHABETS[hasard(ALPHABETS.length)]!
  const motif = Array.from({ length: 50 }, () => alphabet[hasard(alphabet.length)]!).join("")
  return motif.repeat(Math.ceil(longueur / 50)).slice(0, hasard(longueur))
}

const repeter = <T>(nombre: number, faire: (rang: number) => T): T[] => Array.from({ length: nombre }, (_, rang) => faire(rang))

/** Des nombres qui changent de longueur quand un programme les relit puis les réécrit. */
const NOMBRES = ["7", "1e15", "1E-7", "12345678901234567890123", "123456789012345678.0"]

/** Du JSON tel qu'un modèle peut l'écrire : champs minuscules, longues listes de nombres, texte tout en `\uXXXX`. */
function tirerJson(hasard: Hasard, taille: number): string {
  const nombre = NOMBRES[hasard(NOMBRES.length)]!
  const champs = repeter(hasard(40), (rang) => `"${rang.toString(36)}":${nombre}`)
  const liste = repeter(hasard(taille), () => nombre)
  const echappe = "\\ua015".repeat(hasard(2) * hasard(3 * taille))
  return `{${[...champs, `"liste":[${liste.join(",")}]`, `"texte":"${echappe}"`].join(",")}}`
}

type Contenu = { textes: string[]; images: number; outils: string[]; appels: string[] }

/** `petite` : quelques milliers de jetons, sans image ; ce que le fournisseur ajoute y pèse le plus. */
function tirerContenu(hasard: Hasard, petite: boolean): Contenu {
  // Beaucoup de messages très courts, ou un long texte qui passe les seuils de prix.
  const tailles: [nombre: number, longueur: number][] = [[60, 4], [10, 400], [1, 150_000]]
  const [nombre, longueur] = tailles[hasard(petite ? 2 : 3)]!
  return {
    textes: repeter(1 + hasard(nombre), () => tirerTexte(hasard, longueur)),
    images: petite ? 0 : hasard(2) * hasard(3),
    outils: repeter(hasard(2) * hasard(petite ? 4 : 60), () => tirerJson(hasard, 200)),
    appels: repeter(hasard(2) * hasard(petite ? 4 : 20), () => tirerJson(hasard, petite ? 200 : 2_000)),
  }
}

const NOM = "f"
const ADRESSE = `data:image/png;base64,${PIXEL}`

function corpsAnthropic({ textes, images, outils, appels }: Contenu, hasard: Hasard): Objet {
  const cache = { type: "ephemeral", ttl: hasard(2) === 0 ? "5m" : "1h" }
  const source = { type: "base64", media_type: "image/png", data: PIXEL }
  return {
    messages: [
      { role: "user", content: [{ type: "text", text: "a", cache_control: cache }] },
      ...textes.map((content) => ({ role: "user", content })),
      { role: "user", content: repeter(images, () => ({ type: "image", source })) },
      { role: "assistant", content: appels.map((ecrit) => ({ type: "tool_use", name: NOM, input: JSON.parse(ecrit) })) },
    ],
    tools: outils.map((ecrit) => ({ name: NOM, input_schema: JSON.parse(ecrit) })),
  }
}

function corpsOpenai({ textes, images, outils, appels }: Contenu, hasard: Hasard): Objet {
  const detail = [undefined, "auto", "low", "high"][hasard(4)]
  return {
    input: [
      ...textes.map((content) => ({ role: "user", content })),
      { role: "user", content: repeter(images, () => ({ type: "input_image", image_url: ADRESSE, ...(detail ? { detail } : {}) })) },
      ...appels.map((ecrit) => ({ type: "function_call", name: NOM, arguments: ecrit })),
    ],
    tools: outils.map((ecrit) => ({ type: "function", name: NOM, parameters: JSON.parse(ecrit) })),
  }
}

function corpsGoogle({ textes, images, outils, appels }: Contenu): Objet {
  return {
    contents: [
      ...textes.map((text) => ({ role: "user", parts: [{ text }] })),
      { role: "user", parts: repeter(images, () => ({ inlineData: { mimeType: "image/png", data: PIXEL } })) },
      { role: "model", parts: appels.map((ecrit) => ({ functionCall: { name: NOM, args: JSON.parse(ecrit) } })) },
    ],
    tools: [{ functionDeclarations: outils.map((ecrit) => ({ name: NOM, parameters: JSON.parse(ecrit) })) }],
  }
}

function corpsChat({ textes, images, outils, appels }: Contenu): Objet {
  const appel = (ecrit: string) => ({ type: "function", function: { name: NOM, arguments: ecrit } })
  return {
    messages: [
      ...textes.map((content) => ({ role: "user", content })),
      { role: "user", content: repeter(images, () => ({ type: "image_url", image_url: { url: ADRESSE, detail: "high" } })) },
      { role: "assistant", content: null, tool_calls: appels.map(appel) },
    ],
    tools: outils.map((ecrit) => ({ type: "function", function: { name: NOM, parameters: JSON.parse(ecrit) } })),
  }
}

const BORNES = { anthropic: "max_tokens", openai: "max_output_tokens", chat: "max_tokens" }

type DemandeTiree = { corps: Objet; chemin?: string }

/** Une demande entière, avec la sortie bornée à `sortie` jetons. */
export function tirerDemande(hasard: Hasard, { fournisseur, id }: Modele, sortie: number, petite = false): DemandeTiree {
  const contenu = tirerContenu(hasard, petite)
  const format = formatDe(fournisseur)
  if (format === "google") {
    const corps = { ...corpsGoogle(contenu), generationConfig: { maxOutputTokens: sortie } }
    return { corps, chemin: `/v1/google/models/${id}:streamGenerateContent?alt=sse` }
  }
  const ecrire = { anthropic: corpsAnthropic, openai: corpsOpenai, chat: corpsChat }[format]
  return { corps: { ...ecrire(contenu, hasard), model: id, stream: true, [BORNES[format]]: sortie } }
}

// --- Ce que lira le modèle ---------------------------------------------------------------------

type Piece = { texte: string } | "image" | { nom: string; arguments: string }
type Tour = { agent: boolean; pieces: Piece[] }
/** La même conversation, quel que soit le format d'où elle vient. */
type Conversation = { tours: Tour[]; outils: string[] }

const listeDe = (valeur: unknown) => (Array.isArray(valeur) ? valeur : []) as Objet[]
const appelObjet = (nom: unknown, champs: unknown): Piece => ({ nom: String(nom), arguments: JSON.stringify(champs) })

function lirePiece(piece: Objet): Piece {
  if (typeof piece.text === "string") return { texte: piece.text }
  if (piece.type === "tool_use") return appelObjet(piece.name, piece.input)
  const { name, args } = (piece.functionCall ?? {}) as Objet
  return name === undefined ? "image" : appelObjet(name, args)
}

function lireTour(message: Objet): Tour {
  const agent = ["assistant", "model"].includes(String(message.role)) || message.type === "function_call"
  const contenu = message.content ?? message.parts
  const appels = message.type === "function_call" ? [message] : listeDe(message.tool_calls).map((appel) => appel.function as Objet)
  return {
    agent,
    pieces: [
      ...(typeof contenu === "string" ? [{ texte: contenu }] : listeDe(contenu).map(lirePiece)),
      ...appels.map((appel) => ({ nom: String(appel.name), arguments: String(appel.arguments) })),
    ],
  }
}

function lireConversation(corps: Objet): Conversation {
  const messages = listeDe(corps.messages ?? corps.input ?? corps.contents)
  const outils = listeDe(corps.tools).flatMap((outil) => (outil.functionDeclarations ? listeDe(outil.functionDeclarations) : [outil]))
  return { tours: messages.map(lireTour), outils: outils.map((outil) => JSON.stringify(outil)) }
}

/** `repr` d'un nombre à virgule en Python, qui sert les gabarits publiés. Un entier y garde tous ses chiffres. */
function nombrePython(ecrit: string): string {
  if (!/[.eE]/.test(ecrit)) return ecrit
  const valeur = Number(ecrit)
  const taille = Math.abs(valeur)
  if (taille !== 0 && (taille < 1e-4 || taille >= 1e16)) return valeur.toExponential().replace(/([+-])(\d)$/, "$10$2")
  return Number.isInteger(valeur) ? `${valeur}.0` : String(valeur)
}

const MORCEAUX_JSON = /"(?:[^"\\]|\\.)*"|[-+0-9.eE]+|[a-z]+|[{}[\],:]/g

/** `json.dumps(json.loads(écrit), ensure_ascii=False)`, morceau par morceau. */
function reecrire(morceaux: string[]): string {
  return morceaux
    .map((morceau) => {
      if (morceau.startsWith('"')) return JSON.stringify(JSON.parse(morceau))
      if (/^[-0-9]/.test(morceau)) return nombrePython(morceau)
      return morceau === "," || morceau === ":" ? `${morceau} ` : morceau
    })
    .join("")
}

/** Les paramètres d'un appel ; un texte y perd ses guillemets et ses échappements. */
function lireParametres(ecrit: string): { nom: string; valeur: string }[] {
  const morceaux = (ecrit.match(MORCEAUX_JSON) ?? []).slice(1, -1)
  const parametres: { nom: string; valeur: string }[] = []
  let profondeur = 0
  let debut = 0
  for (let rang = 0; rang <= morceaux.length; rang += 1) {
    const morceau = morceaux[rang] ?? ","
    if ("{[".includes(morceau)) profondeur += 1
    if ("}]".includes(morceau)) profondeur -= 1
    if (morceau !== "," || profondeur > 0) continue
    const [nom, , ...valeur] = morceaux.slice(debut, rang)
    debut = rang + 1
    if (nom === undefined) continue
    const texte = valeur.length === 1 && valeur[0]!.startsWith('"')
    parametres.push({ nom: JSON.parse(nom), valeur: texte ? JSON.parse(valeur[0]!) : reecrire(valeur) })
  }
  return parametres
}

/** Un gabarit alterne des balises, déjà coupées en jetons, et des textes, dont chaque octet en vaut un. */
type Ecrivain = { balises: (...jetons: string[]) => void; texte: (contenu: string) => void; image: () => void }

/** encoding_dsv32.py de DeepSeek (dépôt public du modèle). */
function gabaritDeepseek({ tours, outils }: Conversation, { balises, texte, image }: Ecrivain): void {
  const DSML = "｜DSML｜"
  for (const outil of outils) {
    texte(reecrire(outil.match(MORCEAUX_JSON) ?? []))
    balises("\n")
  }
  for (const { agent, pieces } of tours) {
    if (!agent) balises("<｜User｜>")
    const appels = pieces.filter((piece) => typeof piece === "object" && "nom" in piece)
    for (const piece of pieces) if (piece === "image") image()
      else if ("texte" in piece) texte(piece.texte)
    if (appels.length > 0) balises("\n\n", "<", DSML, "function", "_calls", ">", "\n")
    for (const appel of appels) {
      balises("<", DSML, "inv", "oke", " name", '="')
      texte(appel.nom)
      balises('">', "\n")
      for (const { nom, valeur } of lireParametres(appel.arguments)) {
        balises("<", DSML, "parameter", " name", '="')
        texte(nom)
        balises('"', " string", '="', "false", '">')
        texte(valeur)
        balises("</", DSML, "parameter", ">", "\n")
      }
      balises("\n", "</", DSML, "inv", "oke", ">", "\n")
    }
    if (appels.length > 0) balises("</", DSML, "function", "_calls", ">")
    balises(...(agent ? ["<｜end▁of▁sentence｜>"] : ["<｜Assistant｜>", "<think>"]))
  }
}

/** chat_template.jinja de Qwen (dépôt public du modèle). */
function gabaritQwen({ tours, outils }: Conversation, { balises, texte, image }: Ecrivain): void {
  for (const outil of outils) {
    balises("\n")
    texte(reecrire(outil.match(MORCEAUX_JSON) ?? []))
  }
  for (const { agent, pieces } of tours) {
    balises("<|im_start|>", agent ? "assistant" : "user", "\n", ...(agent ? ["<think>", "\n", "\n", "</think>", "\n\n"] : []))
    for (const piece of pieces) {
      if (piece === "image") image()
      else if ("texte" in piece) texte(piece.texte)
      else {
        balises("\n", "<tool_call>", "\n", "<", "function", "=")
        texte(piece.nom)
        balises(">", "\n")
        for (const { nom, valeur } of lireParametres(piece.arguments)) {
          balises("<", "parameter", "=")
          texte(nom)
          balises(">", "\n")
          texte(valeur)
          balises("\n", "</", "parameter", ">", "\n")
        }
        balises("</", "function", ">", "\n", "</tool_call>")
      }
    }
    balises("<|im_end|>", "\n")
  }
}

// --- Facture ----------------------------------------------------------------------------------

/** Ce que chaque documentation donne comme maximum pour une image, au détail que nous envoyons. */
const IMAGE_MAX: Record<NomFournisseur, number> = {
  anthropic: 4_784, // « Max visual tokens », modèles 4.7 et suivants
  openai: 3_000, // « high » : 2 500 carreaux × 1,2
  google: 1_120, // media_resolution non précisée, Gemini 3 et 4
  deepseek: 1_024,
  qwen: 16_384 + 2, // « high » : 16 777 216 pixels, puis vision_bos et vision_eos
  openrouter: 16_384 + 2, // le plus haut des autres : il en relaie
}
/** OpenAI sans « high » ni « low » : jusqu'à 30 000 carreaux × 1,2. */
const IMAGE_OPENAI_SANS_BORNE = 36_000
/** Le texte d'explication des outils : moins de 1 500 octets dans les deux gabarits, 406 jetons chez Anthropic. */
const CONSIGNE_OUTILS = 1_500

/** Anthropic, OpenAI et Google ne publient pas leur gabarit : celui de DeepSeek, le plus bavard, en tient lieu. */
export function jetonsFactures(fournisseur: NomFournisseur, { brut, corps }: Appel): number {
  const conversation = lireConversation(corps)
  const sansBorne = fournisseur === "openai" && !/"detail":"(?:high|low)"/.test(brut)
  let jetons = /"(?:tools|tool_calls|functionCall|tool_use)"/.test(brut) ? CONSIGNE_OUTILS : 0
  let suite = ""
  const vider = () => {
    // Le découpage de Qwen commence par une normalisation NFC.
    jetons += octets(fournisseur === "qwen" ? suite.normalize("NFC") : suite).length
    suite = ""
  }
  const ecrivain: Ecrivain = {
    balises: (...morceaux) => {
      vider()
      jetons += morceaux.length
    },
    texte: (contenu) => void (suite += contenu),
    image: () => {
      vider()
      jetons += sansBorne ? IMAGE_OPENAI_SANS_BORNE : IMAGE_MAX[fournisseur]
    },
  }
  if (fournisseur === "qwen") gabaritQwen(conversation, ecrivain)
  else gabaritDeepseek(conversation, ecrivain)
  vider()
  return jetons
}

/** La réponse qui facture tout cela, chaque jeton d'entrée au prix d'écriture du cache. */
export function reponseFacturee(fournisseur: NomFournisseur, appel: Appel, sortie: number): Response {
  const entree = jetonsFactures(fournisseur, appel)
  const evenements: Record<ReturnType<typeof formatDe>, Objet[]> = {
    anthropic: [
      { type: "message_start", message: { usage: usageAnthropic(entree, appel.brut.includes('"ttl":"1h"')) } },
      { type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { output_tokens: sortie } },
    ],
    openai: [
      {
        type: "response.incomplete",
        response: { usage: { input_tokens: entree, input_tokens_details: { cache_write_tokens: entree }, output_tokens: sortie } },
      },
    ],
    google: [
      {
        candidates: [{ finishReason: "MAX_TOKENS" }],
        usageMetadata: { promptTokenCount: entree, candidatesTokenCount: 0, thoughtsTokenCount: sortie },
      },
    ],
    chat: [
      {
        choices: [{ delta: {}, finish_reason: "length" }],
        usage: {
          prompt_tokens: entree,
          prompt_tokens_details: { cache_creation_input_tokens: entree },
          completion_tokens: sortie,
        },
      },
    ],
  }
  const flux = evenements[formatDe(fournisseur)].map((evenement) => `data: ${JSON.stringify(evenement)}\n\n`)
  return reponseFlux(fluxOctets(flux))
}

const usageAnthropic = (ecrits: number, long: boolean) => ({
  input_tokens: 0,
  cache_creation_input_tokens: ecrits,
  cache_creation: long ? { ephemeral_1h_input_tokens: ecrits } : { ephemeral_5m_input_tokens: ecrits },
  output_tokens: 1,
})
