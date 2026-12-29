// `GET /v1/modeles` : les modèles servis, ce qu'ils savent faire et à quelle vitesse ils consomment la limite.
// Chaque champ est nommé ici : ni prix, ni note, ni réserve sur un modèle ne peuvent sortir de la table par recopie.
import { contexteAccepte } from "./demande.ts"
import { FOURNISSEURS } from "./fournisseurs.ts"
import { aPrixComplet, coutReel, entreeAvantHausse, estAbordable, estOuvert } from "./prix.ts"
import type { Modele } from "./prix.ts"
import type { NomFormat, NomFournisseur, Plafonds, Usage } from "./types.ts"

export type ModeleAnnonce = Pick<
  Modele,
  "fournisseur" | "nom" | "role" | "sortieMax" | "contexte" | "outils" | "images" | "pdf" | "temperature" | "champReflexion" | "reflexion"
> & {
  format: NomFormat
  modele: string
  /** Au-delà, la même demande consomme la limite plus vite : l'agent a intérêt à résumer avant. */
  entreeConseillee?: number
  /** Combien de fois plus vite que le moins cher des modèles servis. Une indication : la limite se décompte au coût réel. */
  vitesse: number
}

/**
 * L'usage type qui compare les modèles : trois demandes d'une conversation qui s'allonge, relue en cache, chacune
 * avec un peu de neuf et une réponse. À revoir avec des usages mesurés.
 */
const USAGE_TYPE: Usage[] = [20_000, 90_000, 150_000].map((cacheLecture) => ({
  entree: 0,
  cacheLecture,
  cacheEcriture: 5_000,
  cacheEcritureLongue: 0,
  sortie: 1_000,
}))

const coutType = (modele: Modele) => USAGE_TYPE.reduce((total, usage) => total + coutReel(modele, usage), 0)
const arrondir = (valeur: number) => Math.round(valeur * 10) / 10

export function annoncerModeles(
  table: readonly Modele[],
  ouverts: readonly NomFournisseur[],
  plafonds: Plafonds,
): ModeleAnnonce[] {
  const servis = table.filter(
    (modele) =>
      ouverts.includes(modele.fournisseur) && estOuvert(modele) && aPrixComplet(modele) && estAbordable(modele, plafonds),
  )
  const reference = Math.min(...servis.map(coutType))
  return servis.map((modele) => {
    const { champReflexion, reflexion } = modele
    const contexte = contexteAccepte(modele, plafonds)
    const entreeConseillee = entreeAvantHausse(modele, contexte - modele.sortieMax)
    return {
      fournisseur: modele.fournisseur,
      format: FOURNISSEURS[modele.fournisseur].format,
      modele: modele.id,
      nom: modele.nom,
      role: modele.role,
      sortieMax: modele.sortieMax,
      contexte,
      ...(entreeConseillee === undefined ? {} : { entreeConseillee }),
      outils: modele.outils,
      images: modele.images,
      pdf: modele.pdf,
      temperature: modele.temperature,
      ...(champReflexion === undefined ? {} : { champReflexion }),
      ...(reflexion === undefined
        ? {}
        : { reflexion: { niveaux: reflexion.niveaux, interrupteur: reflexion.interrupteur } }),
      vitesse: arrondir(coutType(modele) / reference),
    }
  })
}
