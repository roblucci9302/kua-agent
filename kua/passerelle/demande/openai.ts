// API Responses d'OpenAI, telle que l'écrit @ai-sdk/openai avec `store: false`.
import type { Objet } from "../types.ts"
import {
  booleen,
  enNotant,
  enregistrement,
  entierPositif,
  imageEnLigne,
  libre,
  liste,
  nombre,
  objet,
  parametresEcrits,
  parmi,
  selonType,
  texte,
  texteOu,
} from "./regles.ts"
import type { Regle } from "./regles.ts"

const REFLEXION_CHIFFREE = "reasoning.encrypted_content"

const partieTexte = objet({ type: texte, text: texte }, { requis: ["text"] })
const champsImage = objet(
  { type: texte, image_url: imageEnLigne, detail: parmi("low", "high", "auto") },
  { requis: ["image_url"], interdits: { file_id: "piece" } },
)
/** « auto » laisse une image monter à 36 000 jetons ; « high » s'arrête à 3 000. */
const partieImage: Regle = (valeur, contexte) => {
  const propre = enregistrement(champsImage(valeur, contexte))
  return { ...propre, detail: propre.detail === "low" ? "low" : "high" }
}
const parties = liste(
  selonType(
    {
      input_text: partieTexte,
      output_text: partieTexte,
      input_image: partieImage,
      refusal: objet({ type: texte, refusal: texte }),
    },
    "piece",
  ),
)

const TYPE_MESSAGE = "message"
const element = selonType(
  {
    [TYPE_MESSAGE]: objet(
      {
        type: texte,
        role: parmi("system", "developer", "user", "assistant"),
        content: texteOu(parties),
        phase: texte,
      },
      { requis: ["role", "content"] },
    ),
    // Sans contenu chiffré, l'élément renverrait à une réflexion gardée chez le fournisseur.
    reasoning: enNotant(
      "reflexionChiffree",
      objet(
        { type: texte, encrypted_content: texte, summary: liste(objet({ type: parmi("summary_text"), text: texte })) },
        { requis: ["encrypted_content"] },
      ),
    ),
    function_call: enNotant("outils", objet({ type: texte, call_id: texte, name: texte, arguments: parametresEcrits })),
    function_call_output: enNotant("outils", objet({ type: texte, call_id: texte, output: texteOu(parties) })),
  },
  "piece",
  TYPE_MESSAGE,
)

const fonction = objet(
  { type: texte, name: texte, description: texte, parameters: libre, strict: booleen },
  { requis: ["name"] },
)
const choixOutil = selonType({ function: objet({ type: texte, name: texte }) }, "outil")

/** Les autres ajouts possibles viennent d'outils hébergés. */
const ajouts: Regle = (valeur, contexte) => {
  const demandes = liste(texte)(valeur, contexte)
  return Array.isArray(demandes) ? demandes.filter((ajout) => ajout === REFLEXION_CHIFFREE) : []
}

export const corpsOpenai = objet(
  {
    model: texte,
    input: texteOu(liste(element)),
    instructions: texte,
    max_output_tokens: entierPositif,
    temperature: nombre,
    top_p: nombre,
    text: objet({
      verbosity: texte,
      format: objet({
        type: parmi("text", "json_object", "json_schema"),
        name: texte,
        description: texte,
        strict: booleen,
        schema: enNotant("schemaImpose", libre),
      }),
    }),
    reasoning: objet({ effort: texte, summary: texte }),
    include: ajouts,
    prompt_cache_key: texte,
    parallel_tool_calls: booleen,
    truncation: parmi("auto", "disabled"),
    tools: enNotant("outils", liste(selonType({ function: fonction }, "outil"))),
    tool_choice: enNotant("outils", (valeur, contexte) =>
      typeof valeur === "string" ? parmi("auto", "none", "required")(valeur, contexte) : choixOutil(valeur, contexte),
    ),
    store: booleen,
    stream: booleen,
  },
  { requis: ["model", "input"] },
)

export function finaliserOpenai(corps: Objet, sortieMax: number): { corps: Objet; sortie: number } {
  const sortie = Math.min(Number(corps.max_output_tokens ?? sortieMax), sortieMax)
  return { corps: { ...corps, max_output_tokens: sortie, store: false }, sortie }
}
