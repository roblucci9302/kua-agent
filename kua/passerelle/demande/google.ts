// API generateContent de Google, telle que l'écrit @ai-sdk/google. Elle accepte aussi chaque champ en
// `snake_case` : ces variantes sont inconnues ici, donc retirées ou refusées.
import type { Objet } from "../types.ts"
import {
  booleen,
  enNotant,
  enregistrement,
  entierPositif,
  imageBase64,
  libre,
  liste,
  nombre,
  objet,
  parametres,
  parmi,
  refuser,
  texte,
  typeImage,
} from "./regles.ts"
import type { Raison, Regle } from "./regles.ts"

const PAR_ADRESSE: Record<string, Raison> = { fileData: "piece", file_data: "piece" }
const CONTENUS = ["text", "inlineData", "functionCall", "functionResponse"]

const imageJointe = objet({ mimeType: typeImage, data: imageBase64 }, { requis: ["mimeType", "data"] })
const pieceResultat = objet({ inlineData: imageJointe }, { requis: ["inlineData"], interdits: PAR_ADRESSE })
const champsPartie = objet(
  {
    text: texte,
    thought: booleen,
    thoughtSignature: enNotant("reflexionChiffree", texte),
    inlineData: imageJointe,
    functionCall: enNotant("outils", objet({ id: texte, name: texte, args: parametres }, { requis: ["name"] })),
    functionResponse: enNotant("outils", objet({ id: texte, name: texte, response: libre, parts: liste(pieceResultat) })),
  },
  { interdits: PAR_ADRESSE },
)
const partie: Regle = (valeur, contexte) => {
  const propre = enregistrement(champsPartie(valeur, contexte))
  return CONTENUS.some((contenu) => Object.hasOwn(propre, contenu)) ? propre : refuser("piece")
}

const fonctions = objet({
  functionDeclarations: liste(objet({ name: texte, description: texte, parameters: libre }, { requis: ["name"] })),
})
/** Chaque outil hébergé de Google est un champ de plus dans cet objet : tout champ de plus refuse. */
const outil: Regle = (valeur, contexte) =>
  Object.keys(enregistrement(valeur)).every((cle) => cle === "functionDeclarations")
    ? fonctions(valeur, contexte)
    : refuser("outil")

export const corpsGoogle = objet(
  {
    contents: liste(objet({ role: parmi("user", "model"), parts: liste(partie) }, { requis: ["parts"] })),
    systemInstruction: objet({ role: texte, parts: liste(objet({ text: texte }, { requis: ["text"] })) }),
    tools: enNotant("outils", liste(outil)),
    toolConfig: enNotant(
      "outils",
      objet({ functionCallingConfig: objet({ mode: texte, allowedFunctionNames: liste(texte) }) }),
    ),
    generationConfig: objet({
      maxOutputTokens: entierPositif,
      temperature: nombre,
      topK: nombre,
      topP: nombre,
      frequencyPenalty: nombre,
      presencePenalty: nombre,
      stopSequences: liste(texte),
      seed: nombre,
      responseMimeType: texte,
      responseSchema: enNotant("schemaImpose", libre),
      thinkingConfig: objet({ includeThoughts: booleen, thinkingLevel: texte, thinkingBudget: nombre }),
    }),
  },
  { requis: ["contents"] },
)

export function finaliserGoogle(corps: Objet, sortieMax: number): { corps: Objet; sortie: number } {
  const generation = corps.generationConfig === undefined ? {} : enregistrement(corps.generationConfig)
  const sortie = Math.min(Number(generation.maxOutputTokens ?? sortieMax), sortieMax)
  return { corps: { ...corps, generationConfig: { ...generation, maxOutputTokens: sortie } }, sortie }
}
