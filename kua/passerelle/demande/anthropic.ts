// API Messages d'Anthropic, telle que l'écrit @ai-sdk/anthropic.
import type { Objet } from "../types.ts"
import {
  booleen,
  enregistrement,
  entierPositif,
  imageBase64,
  libre,
  liste,
  nombre,
  objet,
  parametres,
  parmi,
  selonType,
  texte,
  texteOu,
  typeImage,
} from "./regles.ts"
import type { Regle } from "./regles.ts"

const champsCache = objet({ type: parmi("ephemeral"), ttl: parmi("5m", "1h") }, { requis: ["type"] })
const cache: Regle = (valeur, contexte) => {
  const propre = enregistrement(champsCache(valeur, contexte))
  if (propre.ttl === "1h") contexte.cacheLong = true
  return propre
}

const blocTexte = objet({ type: texte, text: texte, cache_control: cache }, { requis: ["text"] })
const source = selonType(
  { base64: objet({ type: texte, media_type: typeImage, data: imageBase64 }, { requis: ["media_type", "data"] }) },
  "piece",
)
const blocImage = objet({ type: texte, source, cache_control: cache }, { requis: ["source"] })
const contenuResultat = liste(selonType({ text: blocTexte, image: blocImage }, "piece"))

const blocs = liste(
  selonType(
    {
      text: blocTexte,
      image: blocImage,
      thinking: objet({ type: texte, thinking: texte, signature: texte }),
      redacted_thinking: objet({ type: texte, data: texte }),
      tool_use: objet({ type: texte, id: texte, name: texte, input: parametres, cache_control: cache }),
      tool_result: objet({
        type: texte,
        tool_use_id: texte,
        content: texteOu(contenuResultat),
        is_error: booleen,
        cache_control: cache,
      }),
    },
    "piece",
  ),
)

const TYPE_OUTIL_FONCTION = "custom"
const outil = selonType(
  {
    [TYPE_OUTIL_FONCTION]: objet(
      {
        type: texte,
        name: texte,
        description: texte,
        input_schema: libre,
        cache_control: cache,
        eager_input_streaming: booleen,
        strict: booleen,
      },
      { requis: ["name", "input_schema"] },
    ),
  },
  "outil",
  TYPE_OUTIL_FONCTION,
)

export const corpsAnthropic = objet(
  {
    model: texte,
    max_tokens: entierPositif,
    temperature: nombre,
    top_k: nombre,
    top_p: nombre,
    stop_sequences: liste(texte),
    thinking: objet(
      {
        type: parmi("adaptive", "enabled", "disabled"),
        budget_tokens: entierPositif,
        display: texte,
        block_binding: objet({ prefix_mismatch_behavior: texte }),
      },
      { requis: ["type"] },
    ),
    output_config: objet({ effort: texte, format: objet({ type: parmi("json_schema"), schema: libre }) }),
    cache_control: cache,
    system: texteOu(liste(blocTexte)),
    messages: liste(
      objet({ role: parmi("user", "assistant"), content: texteOu(blocs) }, { requis: ["role", "content"] }),
    ),
    tools: liste(outil),
    tool_choice: objet({
      type: parmi("auto", "any", "tool", "none"),
      name: texte,
      disable_parallel_tool_use: booleen,
    }),
    stream: booleen,
  },
  { requis: ["model", "messages"] },
)

/** Le budget de réflexion se prend sur `max_tokens` : s'il ne laisse plus rien au texte, il descend à la moitié. */
export function finaliserAnthropic(corps: Objet, sortieMax: number): { corps: Objet; sortie: number } {
  const sortie = Math.min(Number(corps.max_tokens ?? sortieMax), sortieMax)
  const reflexion = corps.thinking === undefined ? undefined : enregistrement(corps.thinking)
  if (reflexion?.budget_tokens === undefined || Number(reflexion.budget_tokens) < sortie)
    return { corps: { ...corps, max_tokens: sortie }, sortie }
  const thinking = { ...reflexion, budget_tokens: Math.max(1, Math.floor(sortie / 2)) }
  return { corps: { ...corps, max_tokens: sortie, thinking }, sortie }
}
