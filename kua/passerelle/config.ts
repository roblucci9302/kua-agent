// Squelette : aucune vérification.
import type { Compte } from "./magasin.ts"
import type { Reglages } from "./types.ts"

export type Configuration = { port: number; jetons: [empreinte: string, compte: Compte][]; reglages: Reglages }

export function lireConfiguration(_environnement: Record<string, string | undefined>): Configuration {
  const adresse = ""
  return {
    port: 0,
    jetons: [],
    reglages: {
      fournisseurs: {
        anthropic: { adresse },
        openai: { adresse },
        google: { adresse },
        deepseek: { adresse },
        qwen: { adresse },
      },
      plafonds: { global: 0, compte: 0 },
    },
  }
}
