// Le pire fournisseur que les documentations permettent : un jeton par octet, plus tout ce qu'il ajoute, au prix
// d'entrée le plus haut, jusqu'à la borne de sortie. Écrit sans rien reprendre du calcul de la passerelle.
import type { Modele } from "../prix.ts"
import { estObjet } from "../types.ts"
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

/** Lettres, chiffres, symboles et échappements, chinois, dessins, et une note que la normalisation NFC allonge. */
const ALPHABETS = ["qZxkw", "0123456789", '{}[]();"\\\n\t<', "漢字仮名", "🙂🚀", "\u{1D160}"].map((texte) => [...texte])

function tirerTexte(hasard: Hasard, longueur: number): string {
  const alphabet = ALPHABETS[hasard(ALPHABETS.length)]!
  const motif = Array.from({ length: 50 }, () => alphabet[hasard(alphabet.length)]!).join("")
  return motif.repeat(Math.ceil(longueur / 50)).slice(0, hasard(longueur))
}

const repeter = <T>(nombre: number, faire: (rang: number) => T): T[] => Array.from({ length: nombre }, (_, rang) => faire(rang))

/** Beaucoup de champs minuscules : c'est là qu'un gabarit de fournisseur pèse plus que le JSON. */
const tirerObjet = (hasard: Hasard): Objet => ({
  ...Object.fromEntries(repeter(hasard(40), (rang) => [rang.toString(36), hasard(10)])),
  enum: repeter(hasard(200), () => 1e15),
})

type Contenu = { textes: string[]; images: number; outils: Objet[]; appels: Objet[] }

/** `petite` : quelques milliers de jetons, sans image ; ce que le fournisseur ajoute y pèse le plus. */
function tirerContenu(hasard: Hasard, petite: boolean): Contenu {
  // Beaucoup de messages très courts, ou un long texte qui passe les seuils de prix.
  const tailles: [nombre: number, longueur: number][] = [[60, 4], [10, 400], [1, 150_000]]
  const [nombre, longueur] = tailles[hasard(petite ? 2 : 3)]!
  return {
    textes: repeter(1 + hasard(nombre), () => tirerTexte(hasard, longueur)),
    images: petite ? 0 : hasard(3),
    outils: repeter(hasard(2) * hasard(petite ? 4 : 60), () => tirerObjet(hasard)),
    appels: repeter(hasard(petite ? 4 : 20), () => tirerObjet(hasard)),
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
      { role: "assistant", content: appels.map((input) => ({ type: "tool_use", name: NOM, input })) },
    ],
    tools: outils.map((input_schema) => ({ name: NOM, input_schema })),
  }
}

function corpsOpenai({ textes, images, outils, appels }: Contenu, hasard: Hasard): Objet {
  const detail = [undefined, "auto", "low", "high"][hasard(4)]
  return {
    input: [
      ...textes.map((content) => ({ role: "user", content })),
      { role: "user", content: repeter(images, () => ({ type: "input_image", image_url: ADRESSE, ...(detail ? { detail } : {}) })) },
      ...appels.map((champs) => ({ type: "function_call", name: NOM, arguments: JSON.stringify(champs) })),
    ],
    tools: outils.map((parameters) => ({ type: "function", name: NOM, parameters })),
  }
}

function corpsGoogle({ textes, images, outils, appels }: Contenu): Objet {
  return {
    contents: [
      ...textes.map((text) => ({ role: "user", parts: [{ text }] })),
      { role: "user", parts: repeter(images, () => ({ inlineData: { mimeType: "image/png", data: PIXEL } })) },
      { role: "model", parts: appels.map((args) => ({ functionCall: { name: NOM, args } })) },
    ],
    tools: [{ functionDeclarations: outils.map((parameters) => ({ name: NOM, parameters })) }],
  }
}

function corpsChat({ textes, images, outils, appels }: Contenu): Objet {
  const appel = (champs: Objet) => ({ type: "function", function: { name: NOM, arguments: JSON.stringify(champs).replaceAll("1000000000000000", "1e15") } })
  return {
    messages: [
      ...textes.map((content) => ({ role: "user", content })),
      { role: "user", content: repeter(images, () => ({ type: "image_url", image_url: { url: ADRESSE, detail: "high" } })) },
      { role: "assistant", content: null, tool_calls: appels.map(appel) },
    ],
    tools: outils.map((parameters) => ({ type: "function", function: { name: NOM, parameters } })),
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

// --- Facture ----------------------------------------------------------------------------------

/** Ce que chaque documentation donne comme maximum pour une image, au détail que nous envoyons. */
const IMAGE_MAX: Record<NomFournisseur, number> = {
  anthropic: 4_784, // « Max visual tokens », modèles 4.7 et suivants
  openai: 3_000, // « high » : 2 500 carreaux × 1,2
  google: 1_120, // media_resolution non précisée, Gemini 3 et 4
  deepseek: 1_024,
  qwen: 16_384 + 2, // « high » : 16 777 216 pixels, puis vision_bos et vision_eos
}
/** OpenAI sans « high » ni « low » : jusqu'à 30 000 carreaux × 1,2. */
const IMAGE_OPENAI_SANS_BORNE = 36_000
/** Consigne d'outils : 406 jetons au plus chez Anthropic ; celles de Qwen et DeepSeek font moins de 1 500 octets. */
const CONSIGNE_OUTILS = 1_500
/** Balises d'un message, d'une pièce ou d'un outil (12 : `func_end` du calcul publié par OpenAI). */
const BALISES = 12
/** `<｜DSML｜parameter name="…" string="false">…</｜DSML｜parameter>` : la forme la plus longue d'un paramètre d'appel. */
const BALISES_PARAMETRE = 15
/** `json.dumps` met une espace après chaque virgule et chaque deux-points, et `.0` après un nombre décimal. */
const CHAMP_REECRIT = 4

const compterChamps = (valeur: unknown): number =>
  typeof valeur === "object" && valeur !== null
    ? Object.values(valeur).reduce((total: number, contenu) => total + 1 + compterChamps(contenu), 0)
    : 0

const SCHEMAS = ["input_schema", "parameters"]
const estAppel = (cle: string, valeur: unknown) => cle === "args" || cle === "arguments" || (cle === "input" && !Array.isArray(valeur))

function ajouts(valeur: unknown): number {
  if (Array.isArray(valeur)) return valeur.reduce((total: number, element) => total + BALISES + ajouts(element), 0)
  if (!estObjet(valeur)) return 0
  return Object.entries(valeur).reduce((total, [cle, contenu]) => {
    if (SCHEMAS.includes(cle)) return total + compterChamps(contenu) * CHAMP_REECRIT
    if (!estAppel(cle, contenu)) return total + ajouts(contenu)
    const champs: unknown = typeof contenu === "string" ? JSON.parse(contenu) : contenu
    // Un nombre écrit `1e15` est réécrit en entier.
    const allonge = typeof contenu === "string" ? JSON.stringify(champs).length - contenu.length : 0
    return total + allonge + compterChamps(champs) * CHAMP_REECRIT + Object.keys(champs as Objet).length * BALISES_PARAMETRE
  }, 0)
}

export function jetonsFactures(fournisseur: NomFournisseur, { brut, corps }: Appel): number {
  const images = brut.split(PIXEL).length - 1
  const sansBorne = fournisseur === "openai" && !/"detail":"(?:high|low)"/.test(brut)
  // Le découpage de Qwen commence par une normalisation NFC, qui peut tripler un caractère.
  const texte = fournisseur === "qwen" ? brut.normalize("NFC") : brut
  const outils = /"(?:tools|tool_calls|functionCall|tool_use)"/.test(brut) ? CONSIGNE_OUTILS : 0
  const image = sansBorne ? IMAGE_OPENAI_SANS_BORNE : IMAGE_MAX[fournisseur]
  return octets(texte).length - images * PIXEL.length + images * image + outils + ajouts(corps)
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
