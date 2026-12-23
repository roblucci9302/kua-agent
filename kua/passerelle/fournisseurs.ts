// Les cinq fournisseurs : format de leur API, en-tête de clé, et les seuls chemins relayés.
import type { NomFormat, NomFournisseur } from "./types.ts"

type Fournisseur = { format: NomFormat; enteteCle: "authorization" | "x-api-key" | "x-goog-api-key"; adresse: string }

export const FOURNISSEURS: Record<NomFournisseur, Fournisseur> = {
  anthropic: { format: "anthropic", enteteCle: "x-api-key", adresse: "https://api.anthropic.com/v1" },
  openai: { format: "openai", enteteCle: "authorization", adresse: "https://api.openai.com/v1" },
  google: {
    format: "google",
    enteteCle: "x-goog-api-key",
    adresse: "https://generativelanguage.googleapis.com/v1beta",
  },
  deepseek: { format: "chat", enteteCle: "authorization", adresse: "https://api.deepseek.com" },
  qwen: {
    format: "chat",
    enteteCle: "authorization",
    adresse: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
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

/** `modele` : seulement chez Google, qui le nomme dans le chemin et non dans le corps. */
export type Appel = { suffixe: string; modele?: string }

export const estNomFournisseur = (nom: string): nom is NomFournisseur => Object.hasOwn(FOURNISSEURS, nom)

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
  const attendue = action === "streamGenerateContent" ? REQUETE_FLUX_GOOGLE : ""
  return modele && requete === attendue ? { suffixe: `${reste}${attendue}`, modele } : undefined
}
