// Les cinq fournisseurs du service, et celui du banc d'essai : format de leur API, en-tête de clé, et les seuls chemins relayés.
import type { NomFormat, NomFournisseur } from "./types.ts"

/** Le champ qui borne toute la sortie facturée, réflexion comprise. */
export type ChampSortie = "max_tokens" | "max_completion_tokens"

type Fournisseur = {
  enteteCle: "authorization" | "x-api-key" | "x-goog-api-key"
  adresse: string
  /** `insufficient_quota` y veut dire « trop de demandes à la minute » ; ailleurs, un solde vide. */
  quotaEpuiseEstPassager?: true
  /** Présent : aucune demande ne part, et voici pourquoi. Se lève ici, par un changement relu. */
  ferme?: string
  // Plusieurs fournisseurs partagent `chat` sans borner la sortie par le même champ : chacun doit dire le sien.
  // `intermediaire` : il choisit lui-même un hébergeur, à son prix ; chaque demande borne ce choix (demande/chat.ts).
} & (
  | { format: "chat"; champSortie: ChampSortie; intermediaire?: true }
  | { format: Exclude<NomFormat, "chat"> }
)

/** Sans cette borne, une demande peut coûter plus que sa réservation. */
const REFLEXION_SANS_BORNE =
  "la réflexion est-elle bornée par la sortie demandée ? non documenté pour cette API, à lever par un essai réel"

export const FOURNISSEURS: Record<NomFournisseur, Fournisseur> = {
  anthropic: { format: "anthropic", enteteCle: "x-api-key", adresse: "https://api.anthropic.com/v1" },
  openai: { format: "openai", enteteCle: "authorization", adresse: "https://api.openai.com/v1" },
  google: {
    format: "google",
    enteteCle: "x-goog-api-key",
    adresse: "https://generativelanguage.googleapis.com/v1beta",
    ferme: REFLEXION_SANS_BORNE,
  },
  deepseek: {
    format: "chat",
    enteteCle: "authorization",
    adresse: "https://api.deepseek.com",
    champSortie: "max_tokens",
    ferme: REFLEXION_SANS_BORNE,
  },
  qwen: {
    format: "chat",
    enteteCle: "authorization",
    adresse: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    // `max_tokens` n'y borne pas la réflexion, pourtant facturée.
    champSortie: "max_completion_tokens",
    quotaEpuiseEstPassager: true,
  },
  // Ses modèles ne sont pas dans `modeles.json` : ils vivent dans kua/vrai-modele/, seul à l'ouvrir.
  openrouter: {
    format: "chat",
    enteteCle: "authorization",
    adresse: "https://openrouter.ai/api/v1",
    champSortie: "max_tokens",
    intermediaire: true,
    ferme: "banc d'essai seulement, jamais dans le service",
  },
}

const CHEMIN_UNIQUE: Record<Exclude<NomFormat, "google">, string> = {
  anthropic: "messages",
  openai: "responses",
  chat: "chat/completions",
}
const CHEMIN_GOOGLE = /^models\/([a-z0-9.-]+):(streamGenerateContent|generateContent)$/
const REQUETE_FLUX_GOOGLE = "?alt=sse"
const RACINE = "/v1/"
const CHEMIN_MODELES = "/v1/modeles"

/** `modele` et `flux` : seulement chez Google, qui les dit dans le chemin et non dans le corps. */
export type Appel = { suffixe: string; modele?: string; flux?: boolean }

export const estNomFournisseur = (nom: string): nom is NomFournisseur => Object.hasOwn(FOURNISSEURS, nom)

export const OUVERTS = Object.keys(FOURNISSEURS)
  .filter(estNomFournisseur)
  .filter((nom) => FOURNISSEURS[nom].ferme === undefined)

export const estListeModeles = (methode: string, { pathname, search }: URL) =>
  methode === "GET" && pathname === CHEMIN_MODELES && search === ""

/** Sépare `/v1/<fournisseur>/<reste>` ; `undefined` si le fournisseur est inconnu. */
export function decouper({ pathname }: URL): { fournisseur: NomFournisseur; reste: string } | undefined {
  if (!pathname.startsWith(RACINE)) return undefined
  const [nom = "", ...reste] = pathname.slice(RACINE.length).split("/")
  return estNomFournisseur(nom) ? { fournisseur: nom, reste: reste.join("/") } : undefined
}

export function trouverAppel(fournisseur: NomFournisseur, reste: string, requete: string): Appel | undefined {
  const { format } = FOURNISSEURS[fournisseur]
  if (format !== "google") return reste === CHEMIN_UNIQUE[format] && requete === "" ? { suffixe: reste } : undefined
  const [, modele, action] = CHEMIN_GOOGLE.exec(reste) ?? []
  const flux = action === "streamGenerateContent"
  const attendue = flux ? REQUETE_FLUX_GOOGLE : ""
  return modele && requete === attendue ? { suffixe: `${reste}${attendue}`, modele, flux } : undefined
}
