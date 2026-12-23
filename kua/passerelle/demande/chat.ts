// chat/completions (DeepSeek, Qwen), tel que l'écrivent @ai-sdk/openai-compatible et @ai-sdk/alibaba.
import type { NomFournisseur, Objet } from "../types.ts"
import {
  booleen,
  entierPositif,
  imageEnLigne,
  libre,
  liste,
  nombre,
  objet,
  ouNul,
  parametresEcrits,
  parmi,
  selonType,
  texte,
  texteOu,
} from "./regles.ts"
import type { Regle } from "./regles.ts"

const cache = objet({ type: parmi("ephemeral") }, { requis: ["type"] })
const partieTexte = objet({ type: texte, text: texte, cache_control: cache }, { requis: ["text"] })
const partieImage = objet(
  {
    type: texte,
    image_url: objet({ url: imageEnLigne, detail: parmi("low", "high", "auto") }, { requis: ["url"] }),
    cache_control: cache,
  },
  { requis: ["image_url"] },
)
const contenu = texteOu(liste(selonType({ text: partieTexte, image_url: partieImage }, "piece")))

const appelOutil = selonType(
  {
    function: objet(
      { type: texte, id: texte, function: objet({ name: texte, arguments: parametresEcrits }), cache_control: cache },
      { requis: ["function"] },
    ),
  },
  "outil",
)
const message = objet(
  {
    role: parmi("system", "user", "assistant", "tool"),
    content: ouNul(contenu),
    reasoning_content: texte,
    tool_calls: liste(appelOutil),
    tool_call_id: texte,
    cache_control: cache,
  },
  { requis: ["role"] },
)

const fonction = objet({ name: texte, description: texte, parameters: libre, strict: booleen }, { requis: ["name"] })
const outil = selonType(
  { function: objet({ type: texte, function: fonction, cache_control: cache }, { requis: ["function"] }) },
  "outil",
)
const choixOutil: Regle = selonType(
  { function: objet({ type: texte, function: objet({ name: texte }) }, { requis: ["function"] }) },
  "outil",
)

export const corpsChat = objet(
  {
    model: texte,
    messages: liste(message),
    max_tokens: entierPositif,
    max_completion_tokens: entierPositif,
    temperature: nombre,
    top_p: nombre,
    top_k: nombre,
    frequency_penalty: nombre,
    presence_penalty: nombre,
    stop: texteOu(liste(texte)),
    seed: nombre,
    response_format: objet({
      type: parmi("text", "json_object", "json_schema"),
      json_schema: objet({ name: texte, description: texte, strict: booleen, schema: libre }),
    }),
    reasoning_effort: texte,
    thinking: objet({ type: texte }),
    enable_thinking: booleen,
    thinking_budget: nombre,
    parallel_tool_calls: booleen,
    tools: liste(outil),
    tool_choice: (valeur, contexte) =>
      typeof valeur === "string" ? parmi("auto", "none", "required")(valeur, contexte) : choixOutil(valeur, contexte),
    stream: booleen,
    stream_options: objet({ include_usage: booleen }),
  },
  { requis: ["model", "messages"] },
)

export function finaliserChat(
  corps: Objet,
  sortieMax: number,
  fournisseur: NomFournisseur,
): { corps: Objet; sortie: number } {
  const { max_tokens, max_completion_tokens, stream_options: _, ...reste } = corps
  const sortie = Math.min(Number(max_tokens ?? sortieMax), Number(max_completion_tokens ?? sortieMax), sortieMax)
  // Chez Qwen, `max_tokens` ne borne pas la réflexion, pourtant facturée ; `max_completion_tokens` borne tout.
  const borne = fournisseur === "qwen" ? { max_completion_tokens: sortie } : { max_tokens: sortie }
  // DeepSeek refuse `stream_options` hors d'un flux.
  const usage = corps.stream === true ? { stream_options: { include_usage: true } } : {}
  return { corps: { ...reste, ...borne, ...usage }, sortie }
}
