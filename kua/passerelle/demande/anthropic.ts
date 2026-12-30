// API Messages d'Anthropic, telle que l'écrit @ai-sdk/anthropic.
import type { Modele } from "../prix.ts"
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
      thinking: enNotant("reflexionChiffree", objet({ type: texte, thinking: texte, signature: texte })),
      redacted_thinking: enNotant("reflexionChiffree", objet({ type: texte, data: texte })),
      tool_use: enNotant("outils", objet({ type: texte, id: texte, name: texte, input: parametres, cache_control: cache })),
      tool_result: enNotant(
        "outils",
        objet({
          type: texte,
          tool_use_id: texte,
          content: texteOu(contenuResultat),
          is_error: booleen,
          cache_control: cache,
        }),
      ),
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
    output_config: objet({ effort: texte, format: objet({ type: parmi("json_schema"), schema: enNotant("schemaImpose", libre) }) }),
    cache_control: cache,
    system: texteOu(liste(blocTexte)),
    messages: liste(
      objet({ role: parmi("user", "assistant"), content: texteOu(blocs) }, { requis: ["role", "content"] }),
    ),
    tools: enNotant("outils", liste(outil)),
    tool_choice: enNotant(
      "outils",
      objet({
        type: parmi("auto", "any", "tool", "none"),
        name: texte,
        disable_parallel_tool_use: booleen,
      }),
    ),
    stream: booleen,
  },
  { requis: ["model", "messages"] },
)

/** Un modèle dont la table donne les niveaux règle lui-même son budget : le fabricant refuse alors qu'on le lui impose. */
function reflexionAcceptee(recue: Objet, { reflexion }: Modele, sortie: number): Objet | undefined {
  if (recue.type === "disabled" && reflexion?.interrupteur === false) return undefined
  if (recue.type === "enabled" && reflexion) return { ...recue, type: "adaptive", budget_tokens: undefined }
  // Le budget se prend sur `max_tokens` : s'il ne laisse plus rien au texte, il descend à la moitié.
  if (recue.budget_tokens === undefined || Number(recue.budget_tokens) < sortie) return recue
  return { ...recue, budget_tokens: Math.max(1, Math.floor(sortie / 2)) }
}

const IMPOSE_UN_OUTIL: unknown[] = ["any", "tool"]
const choixAccepte = (recu: Objet, { outilImpose }: Modele): Objet =>
  outilImpose === false && IMPOSE_UN_OUTIL.includes(recu.type) ? { ...recu, type: "auto", name: undefined } : recu

/**
 * Ce que ce modèle refuserait, d'après la table, est traduit ou retiré, et compté dans `adaptes`.
 * Un champ `undefined` ne part pas : JSON l'omet.
 */
export function finaliserAnthropic(corps: Objet, modele: Modele): { corps: Objet; sortie: number; adaptes: number } {
  const sortie = Math.min(Number(corps.max_tokens ?? modele.sortieMax), modele.sortieMax)
  const { thinking, tool_choice: choix } = corps
  const accepte: Objet = {
    ...corps,
    ...(modele.temperature ? {} : { temperature: undefined, top_p: undefined, top_k: undefined }),
    ...(thinking === undefined ? {} : { thinking: reflexionAcceptee(enregistrement(thinking), modele, sortie) }),
    ...(choix === undefined ? {} : { tool_choice: choixAccepte(enregistrement(choix), modele) }),
  }
  // Un champ laissé tel quel garde la même valeur, objet compris : il n'est recopié que s'il change.
  const adaptes = Object.keys(corps).filter((cle) => accepte[cle] !== corps[cle]).length
  return { corps: { ...accepte, max_tokens: sortie }, sortie, adaptes }
}
