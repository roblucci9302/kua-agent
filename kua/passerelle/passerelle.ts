// Squelette : répond toujours « pas encore ».
import type { Magasin } from "./magasin.ts"
import type { Modele } from "./prix.ts"
import type { Journal, Reglages } from "./types.ts"

export type Dependances = {
  reglages: Reglages
  magasin: Magasin
  journal: Journal
  table?: readonly Modele[]
  /** `fetch` par défaut ; remplacé dans les essais. */
  appeler?: (adresse: string, options: RequestInit) => Promise<Response>
  horloge?: () => Date
}

export function creerPasserelle(_dependances: Dependances): (requete: Request) => Promise<Response> {
  return async () => new Response("pas encore", { status: 501 })
}
