// Passage d'un flux d'événements (SSE), à partir d'octets coupés n'importe où : chaque événement part à
// l'octet près dès qu'il est complet, après avoir été montré.
import { assembler } from "./octets.ts"

/**
 * Au-delà, l'événement passe au fil de l'eau sans être gardé ni lu. OpenAI répète consignes et outils dans
 * son dernier événement : il peut peser autant que la demande.
 */
const EVENEMENT_MAX_OCTETS = 16 * 1024 * 1024
const LF = 10
const CR = 13
const RIEN = new Uint8Array(0)

/** Reçoit les données d'un événement ; rend le texte qui le remplace, ou rien pour le laisser passer. */
export type SurDonnees = (donnees: string) => string | undefined
export type Filtre = {
  /** Rend ce qui peut partir maintenant. */
  ajouter(octets: Uint8Array): Uint8Array
  /** Rend ce qui restait. `coupe` : l'amont est tombé, un événement inachevé et illisible est jeté. */
  finir(coupe: boolean): Uint8Array
}

function lireDonnees(evenement: Uint8Array): string {
  const lignes = new TextDecoder().decode(evenement).split(/\r?\n/)
  return lignes.flatMap((ligne) => (ligne.startsWith("data:") ? [ligne.slice("data:".length).trimStart()] : [])).join("\n")
}

export function creerFiltreSse(surDonnees: SurDonnees): Filtre {
  let retenus: Uint8Array[] = []
  let taille = 0
  // La ligne en cours : sa longueur, et si elle ne porte qu'un retour chariot. Vide, elle ferme l'événement.
  let longueurLigne = 0
  let seulementCr = false

  const montrer = (evenement: Uint8Array): Uint8Array => {
    const donnees = lireDonnees(evenement)
    const remplacant = donnees === "" ? undefined : surDonnees(donnees)
    return remplacant === undefined ? evenement : new TextEncoder().encode(remplacant)
  }
  const fermer = (): Uint8Array => {
    const evenement = assembler(retenus)
    const lisible = taille <= EVENEMENT_MAX_OCTETS
    retenus = []
    taille = 0
    return lisible ? montrer(evenement) : evenement
  }
  const retenir = (octets: Uint8Array) => {
    taille += octets.length
    retenus.push(octets)
  }
  /** Dit si la ligne finie à cette position ferme l'événement, et repart sur une ligne neuve. */
  const finirLigne = (octets: Uint8Array, debut: number, fin: number): boolean => {
    const longueur = longueurLigne + fin - debut
    const vide = longueur === 0 || (longueur === 1 && (longueurLigne === 1 ? seulementCr : octets[debut] === CR))
    longueurLigne = 0
    return vide
  }

  return {
    ajouter: (octets) => {
      const partants: Uint8Array[] = []
      let debutEvenement = 0
      let debutLigne = 0
      for (let fin = octets.indexOf(LF); fin !== -1; fin = octets.indexOf(LF, debutLigne)) {
        const complet = finirLigne(octets, debutLigne, fin)
        debutLigne = fin + 1
        if (!complet) continue
        retenir(octets.subarray(debutEvenement, debutLigne))
        partants.push(fermer())
        debutEvenement = debutLigne
      }
      const reste = octets.length - debutLigne
      if (longueurLigne === 0) seulementCr = octets[debutLigne] === CR
      longueurLigne += reste
      if (debutEvenement < octets.length) retenir(octets.subarray(debutEvenement))
      if (taille > EVENEMENT_MAX_OCTETS) {
        partants.push(...retenus)
        retenus = []
      }
      return assembler(partants)
    },
    finir: (coupe) => {
      const lisible = !coupe || estJson(lireDonnees(assembler(retenus)))
      const dernier = fermer()
      return lisible ? dernier : RIEN
    },
  }
}

function estJson(texte: string): boolean {
  try {
    JSON.parse(texte)
    return true
  } catch {
    return false
  }
}

/** Réponse JSON d'un seul tenant : elle passe telle quelle, et n'est montrée qu'à la fin. */
export function creerFiltreJson(surDonnees: SurDonnees): Filtre {
  let vus: Uint8Array[] = []
  let taille = 0
  return {
    ajouter: (octets) => {
      taille += octets.length
      if (taille <= EVENEMENT_MAX_OCTETS) vus.push(octets)
      else vus = []
      return octets
    },
    finir: () => {
      if (taille <= EVENEMENT_MAX_OCTETS) surDonnees(new TextDecoder().decode(assembler(vus)))
      return RIEN
    },
  }
}
