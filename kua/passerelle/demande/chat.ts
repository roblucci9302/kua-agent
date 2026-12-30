// chat/completions (DeepSeek, Qwen), tel que l'écrivent @ai-sdk/openai-compatible et @ai-sdk/alibaba.
import type { ChampSortie } from "../fournisseurs.ts"
import type { Modele } from "../prix.ts"
import type { Objet } from "../types.ts"
import {
  booleen,
  enNotant,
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
    tool_calls: enNotant("outils", liste(appelOutil)),
    tool_call_id: enNotant("outils", texte),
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
      json_schema: objet({ name: texte, description: texte, strict: booleen, schema: enNotant("schemaImpose", libre) }),
    }),
    reasoning_effort: texte,
    thinking: objet({ type: texte }),
    enable_thinking: booleen,
    thinking_budget: nombre,
    parallel_tool_calls: booleen,
    tools: enNotant("outils", liste(outil)),
    tool_choice: enNotant("outils", (valeur, contexte) =>
      typeof valeur === "string" ? parmi("auto", "none", "required")(valeur, contexte) : choixOutil(valeur, contexte),
    ),
    stream: booleen,
    stream_options: objet({ include_usage: booleen }),
  },
  { requis: ["model", "messages"] },
)

export function finaliserChat(
  corps: Objet,
  sortieMax: number,
  champSortie: ChampSortie,
): { corps: Objet; sortie: number } {
  const { max_tokens, max_completion_tokens, stream_options: _, ...reste } = corps
  const sortie = Math.min(Number(max_tokens ?? sortieMax), Number(max_completion_tokens ?? sortieMax), sortieMax)
  // DeepSeek refuse `stream_options` hors d'un flux.
  const usage = corps.stream === true ? { stream_options: { include_usage: true } } : {}
  return { corps: { ...reste, [champSortie]: sortie, ...usage }, sortie }
}

/**
 * Chez un intermédiaire, la réflexion se règle par un seul champ, et l'hébergeur qu'il choisit ne peut être ni plus cher
 * que la table, ni garder la demande, ni ignorer un réglage en silence. L'appelant ne choisit rien de cela : ces champs ne
 * sont pas dans la liste permise.
 */
export function bornerIntermediaire(corps: Objet, { paliers }: Modele): { corps: Objet; adaptes: number } {
  const { reasoning_effort: effort, enable_thinking: active, thinking, thinking_budget: budget, ...reste } = corps
  const reflexion = active === false ? { enabled: false } : effort === undefined ? undefined : { effort }
  // Le premier palier : c'est le prix affiché d'un hébergeur, et le plus bas que la réservation compte.
  const [palier] = paliers
  if (!palier) throw new Error("modèle sans prix")
  return {
    corps: {
      ...reste,
      ...(reflexion ? { reasoning: reflexion } : {}),
      provider: {
        max_price: { prompt: palier.entree, completion: palier.sortie },
        data_collection: "deny",
        require_parameters: true,
      },
    },
    adaptes: [effort, active, thinking, budget].filter((champ) => champ !== undefined).length,
  }
}
