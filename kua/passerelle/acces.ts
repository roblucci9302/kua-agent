// Qui demande (jeton de Kua), et avec quels en-têtes la demande repart (clé du serveur).
import { FOURNISSEURS } from "./fournisseurs.ts"
import type { Emploi, NomFournisseur } from "./types.ts"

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

/** Posé par la route de complétion du moteur (packages/opencode/src/kua/completion-route.ts) ; jamais transmis au fabricant. */
const ENTETE_EMPLOI = "x-kua-usage"

/** L'emploi annoncé ; l'agent sans l'en-tête, `undefined` pour toute autre valeur. L'annonce se vérifie ensuite (demande/completion.ts). */
export function lireEmploi(entetes: Headers): Emploi | undefined {
  const valeur = entetes.get(ENTETE_EMPLOI)
  if (valeur === null) return "agent"
  return valeur === "completion" ? valeur : undefined
}

const condenser = async (texte: string) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)))

/** SHA-256 en hexadécimal : seule trace du jeton. Chercher par elle ne révèle rien par le temps de réponse. */
export async function empreinte(jeton: string): Promise<string> {
  return Array.from(await condenser(jeton), (octet) => octet.toString(16).padStart(2, "0")).join("")
}

const SECRET_OCTETS = 32
/** 32 octets en base64url, sans remplissage. */
const FORME_SECRET = /^[\w-]{43}$/

const enBase64Url = (octets: Uint8Array) =>
  btoa(String.fromCharCode(...octets)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")

export const tirerSecret = () => enBase64Url(crypto.getRandomValues(new Uint8Array(SECRET_OCTETS)))
export const estSecret = (valeur: unknown): valeur is string => typeof valeur === "string" && FORME_SECRET.test(valeur)
/** Le défi d'un vérificateur : son SHA-256 en base64url, comme dans PKCE (S256). */
export const defiDe = async (verificateur: string) => enBase64Url(await condenser(verificateur))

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
