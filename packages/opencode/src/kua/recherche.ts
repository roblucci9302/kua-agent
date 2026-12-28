// kua_change: module de Kua : la recherche web répond quand l'un des deux services gratuits répond, et tous les modèles l'ont.
//
// Parallel et Exa se joignent sans clé et refusent parfois (limite de débit, panne). La recherche part par Parallel, qui rend
// chaque adresse dans un champ à part (Exa d'abord quand l'utilisateur a posé sa clé Exa), puis une fois par l'autre. Un
// service fixé par l'utilisateur, un arrêt de l'agent ou un réseau refusé par le bac ne basculent pas. Le texte d'un service
// en échec ne va jamais au modèle, et le journal ne porte ni la question ni l'adresse (elle peut porter une clé). Limites
// connues : KUA.md, « La recherche web ».
import { Flag } from "@opencode-ai/core/flag/flag"
import { CLIENT_DE_KUA } from "@opencode-ai/core/kua/client"
import { Cause, Effect } from "effect"

export const RECHERCHE_EN_PANNE =
  "Web search is not answering right now: no search service returned a usable result. Tell the user, and do not make up results."

/** Ce que dit `@kilocode/sandbox` quand il refuse le réseau : ce n'est pas une panne du service. */
const REFUS_DU_BAC = "Sandbox denied outbound network access"

type Fournisseur = "exa" | "parallel" | "kilo-exa"
type Transport = "kilo-rest" | "mcp-parallel" | "mcp-exa-byok" | "mcp-exa-unauth"
export interface Envoi {
  readonly provider: Fournisseur
  readonly transport: Transport
}

/** Sous le client de Kua, l'outil est offert quel que soit le modèle, sauf coupé dans les réglages. */
export const offerteParKua = (reglage: boolean | undefined, client = Flag.KILO_CLIENT) =>
  reglage !== false && client === CLIENT_DE_KUA

/** Le premier service : celui que l'utilisateur a fixé, sinon Exa avec sa clé, sinon Parallel. */
export function serviceDeKua(fixe: string | undefined, cleExa: string | undefined): Fournisseur {
  if (fixe === "exa" || fixe === "parallel" || fixe === "kilo-exa") return fixe
  return cleExa ? "exa" : "parallel"
}

/** Le service choisi, puis l'autre service gratuit, sauf si `fixe` le nomme. */
export function envois(choisi: Envoi, fixe: string | undefined, cleExa: string | undefined): Envoi[] {
  if (fixe === choisi.provider || choisi.provider === "kilo-exa") return [choisi]
  const autre: Envoi =
    choisi.provider === "exa"
      ? { provider: "parallel", transport: "mcp-parallel" }
      : { provider: "exa", transport: cleExa ? "mcp-exa-byok" : "mcp-exa-unauth" }
  return [choisi, autre]
}

/** Le journal du moteur note chaque demande d'accord avec son motif ; celui d'une recherche est la question de l'utilisateur. */
export const pourLeJournal = (permission: string, motif: string) => (permission === "websearch" ? "(web search)" : motif)

/** Parallel répond un JSON, dont la liste est vide ; Exa le dit en une phrase. */
function sansResultat(texte: string): boolean {
  if (/^\s*no (?:search )?results found/i.test(texte)) return true
  try {
    const lu: unknown = JSON.parse(texte)
    return typeof lu === "object" && lu !== null && "results" in lu && Array.isArray(lu.results) && !lu.results.length
  } catch {
    return false // Du texte, pas du JSON.
  }
}

/** Un service a bien répondu, et n'a rien trouvé : ce n'est pas une panne. */
export const RIEN_TROUVE = "No search results found. Please try a different query."

/**
 * Le premier envoi qui rend quelque chose, avec ce qu'il rend ; sinon ce qu'il faut dire. Une panne, même un délai, ou une
 * réponse sans résultat passe au suivant.
 */
export const chercher = Effect.fn("KuaRecherche.chercher")(function* <E, R>(
  liste: readonly Envoi[],
  envoyer: (envoi: Envoi) => Effect.Effect<string | undefined, E, R>,
  arret: AbortSignal,
) {
  let phrase = RECHERCHE_EN_PANNE
  for (const envoi of liste) {
    if (envoi !== liste[0] && arret.aborted) break
    const resultat = yield* envoyer(envoi).pipe(
      Effect.catchCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause)
        // L'erreur d'origine porte l'adresse jointe, donc la clé Exa de l'utilisateur : elle ne sort pas d'ici.
        if (Cause.pretty(cause).includes(REFUS_DU_BAC)) return Effect.die(new Error(REFUS_DU_BAC))
        if (arret.aborted) return Effect.interrupt
        return Effect.as(Effect.logWarning("kua web search failed", { provider: envoi.provider }), undefined)
      }),
    )
    if (resultat && !sansResultat(resultat)) return { envoi, resultat, phrase }
    if (resultat) phrase = RIEN_TROUVE
  }
  return { envoi: undefined, resultat: undefined, phrase }
})
