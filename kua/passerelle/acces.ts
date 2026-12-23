// Qui demande (jeton de Kua), et avec quels en-têtes la demande repart (clé du serveur).
import { FOURNISSEURS } from "./fournisseurs.ts"
import type { NomFournisseur } from "./types.ts"

const PORTEUR = "Bearer "
const LONGUEUR_JETON_MAX = 512
const VERSION_ANTHROPIC = "2023-06-01"
/** Options d'essai d'Anthropic que le moteur emploie ; aucune ne change le prix ni ne garde de données. */
const BETAS_PERMIS = new Set([
  "interleaved-thinking-2025-05-14",
  "fine-grained-tool-streaming-2025-05-14",
  "thinking-binding-controls-2026-08-01",
  "structured-outputs-2025-11-13",
])

/** Le jeton, lu dans l'en-tête où le SDK de ce fournisseur met sa clé, et nulle part ailleurs. */
export function lireJeton(entetes: Headers, fournisseur?: NomFournisseur): string | undefined {
  const nom = fournisseur ? FOURNISSEURS[fournisseur].enteteCle : "authorization"
  const valeur = entetes.get(nom) ?? ""
  if (nom === "authorization" && !valeur.startsWith(PORTEUR)) return undefined
  const jeton = nom === "authorization" ? valeur.slice(PORTEUR.length) : valeur
  return jeton.length > 0 && jeton.length <= LONGUEUR_JETON_MAX ? jeton : undefined
}

/** SHA-256 en hexadécimal : seule trace du jeton. Chercher par elle ne révèle rien par le temps de réponse. */
export async function empreinte(jeton: string): Promise<string> {
  const condense = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(jeton))
  return Array.from(new Uint8Array(condense), (octet) => octet.toString(16).padStart(2, "0")).join("")
}

export function entetesAmont(fournisseur: NomFournisseur, cle: string, recus: Headers): Record<string, string> {
  const { format, enteteCle } = FOURNISSEURS[fournisseur]
  const entetes: Record<string, string> = {
    "accept-encoding": "identity",
    "content-type": "application/json",
    "user-agent": "kua-passerelle",
    [enteteCle]: enteteCle === "authorization" ? `${PORTEUR}${cle}` : cle,
  }
  if (format !== "anthropic") return entetes
  entetes["anthropic-version"] = VERSION_ANTHROPIC
  const demandes = (recus.get("anthropic-beta") ?? "").split(",").map((beta) => beta.trim())
  const betas = demandes.filter((beta) => BETAS_PERMIS.has(beta))
  if (betas.length > 0) entetes["anthropic-beta"] = betas.join(",")
  return entetes
}
