// kua : une réponse est-elle finie, ou perdue en route ? Le SDK rend « other » dans les deux cas : connexion coupée, flux
// fini sans raison, panne annoncée par le fournisseur. Seule la raison brute les sépare, et elle s'arrête à l'adaptateur
// (session/llm/ai-sdk.ts) : ce module y pose une marque, que lit session/processor.ts. Aucune dépendance au moteur.
import type { ProviderMetadata } from "@opencode-ai/llm"
import { isRecord } from "@/util/record"

/** Une panne dite par le fournisseur. Liste courte exprès : toute autre raison annoncée reste une fin, donc rien à repayer. */
const RAISONS_DE_PANNE: ReadonlySet<string> = new Set([
  "error",
  "insufficient_system_resource", // DeepSeek : plus de machine libre
])
/** Ce que rend le SDK quand il ne sait pas pourquoi la réponse s'arrête. */
const FINS_SANS_SENS: ReadonlySet<string> = new Set(["other", "unknown", "error"])

interface Fin {
  readonly finishReason?: string | undefined
  readonly rawFinishReason?: string | undefined
}

/** « panne » : le fournisseur le dit. « muette » : il n'a rien annoncé, coupure ou habitude (voir reponse-coupee.ts). */
type Sorte = "panne" | "muette"

function sorteDePerte({ finishReason = "unknown", rawFinishReason }: Fin): Sorte | undefined {
  if (rawFinishReason) return RAISONS_DE_PANNE.has(rawFinishReason) ? "panne" : undefined
  return FINS_SANS_SENS.has(finishReason) ? "muette" : undefined
}

/** Marque la fin d'une réponse perdue ; rien ne change pour les autres. */
export function marquerLaPerte(metadata: ProviderMetadata | undefined, fin: Fin): ProviderMetadata | undefined {
  const perdue = sorteDePerte(fin)
  return perdue ? { ...metadata, kua: { ...metadata?.kua, perdue } } : metadata
}

export function lireLaPerte(metadata: ProviderMetadata | undefined): Sorte | undefined {
  const kua = metadata?.kua
  const perdue = isRecord(kua) ? kua.perdue : undefined
  return perdue === "panne" || perdue === "muette" ? perdue : undefined
}
