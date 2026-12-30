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

const perdue = ({ finishReason = "unknown", rawFinishReason }: Fin) =>
  rawFinishReason ? RAISONS_DE_PANNE.has(rawFinishReason) : FINS_SANS_SENS.has(finishReason)

/** Marque la fin d'une réponse perdue ; rien ne change pour les autres. */
export function marquerLaPerte(metadata: ProviderMetadata | undefined, fin: Fin): ProviderMetadata | undefined {
  return perdue(fin) ? { ...metadata, kua: { ...metadata?.kua, perdue: true } } : metadata
}

export function estPerdue(metadata: ProviderMetadata | undefined) {
  const kua = metadata?.kua
  return isRecord(kua) && kua.perdue === true
}
