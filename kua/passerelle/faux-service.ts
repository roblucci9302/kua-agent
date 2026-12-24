// Faux service de comptes, pour les essais et le banc : aucun e-mail ne part, les liens restent en mémoire.
import type { DemandeEnvoi, ServiceComptes } from "./service.ts"

export type FauxService = ServiceComptes & {
  /** Ce que les invitées auraient reçu, du plus ancien au plus récent. */
  envois: { adresse: string; lien: string }[]
}

const ENVOIS_GARDES = 100

/** Comme un vrai service : il refuse une adresse qu'on ne lui a pas préparée, et une preuve qui n'est pas la sienne. */
export function creerFauxService(): FauxService {
  const envois: FauxService["envois"] = []
  const connues = new Set<string>()
  const composer = ({ adresse, retour }: DemandeEnvoi) => {
    if (!connues.has(adresse)) throw new Error("adresse non préparée")
    const preuve = crypto.randomUUID()
    const lien = new URL(retour)
    lien.searchParams.set("preuve", preuve)
    return { lien: lien.href, etat: `${preuve} ${adresse}` }
  }
  return {
    envois,
    preparer: async (adresse) => void connues.add(adresse),
    retirer: async (adresse) => void connues.delete(adresse),
    envoyerLien: async (demande) => {
      const { lien, etat } = composer(demande)
      envois.push({ adresse: demande.adresse, lien })
      if (envois.length > ENVOIS_GARDES) envois.shift()
      return etat
    },
    lienSansEnvoi: async (demande) => composer(demande),
    confirmer: async ({ parametres, etat }) => {
      const [preuve, adresse] = etat.split(" ")
      return parametres.get("preuve") === preuve ? adresse : undefined
    },
  }
}
