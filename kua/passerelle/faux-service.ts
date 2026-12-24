// Faux service de comptes, pour les essais et le banc : aucun e-mail ne part, les liens restent en mémoire.
import type { ServiceComptes } from "./service.ts"

export type FauxService = ServiceComptes & {
  /** Ce que les invitées auraient reçu, du plus ancien au plus récent. */
  envois: { adresse: string; lien: string }[]
}

const pasEcrit = async (): Promise<never> => {
  throw new Error("pas écrit")
}

export function creerFauxService(): FauxService {
  return {
    envois: [],
    preparer: pasEcrit,
    retirer: pasEcrit,
    envoyerLien: pasEcrit,
    lienSansEnvoi: pasEcrit,
    confirmer: pasEcrit,
  }
}
