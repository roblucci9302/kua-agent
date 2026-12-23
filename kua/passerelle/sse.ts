// Passage d'un flux d'événements (SSE), à partir d'octets coupés n'importe où : chaque événement part à
// l'octet près dès qu'il est complet, après avoir été montré.
import { assembler } from "./octets.ts"
import { estObjet } from "./types.ts"
import type { Objet } from "./types.ts"

/**
 * Au-delà, l'événement passe au fil de l'eau sans être gardé ni lu. OpenAI répète consignes et outils dans
 * son dernier événement : il peut peser autant que la demande.
 */
const EVENEMENT_MAX_OCTETS = 16 * 1024 * 1024
const LF = 10
const CR = 13
const RIEN = new Uint8Array(0)

/** Un événement qui devrait porter un objet JSON et n'en porte pas. */
export const ILLISIBLE = Symbol("illisible")
/** Reçoit un événement ; rend le texte qui le remplace, ou rien pour le laisser passer. */
export type SurEvenement = (evenement: Objet | typeof ILLISIBLE) => string | undefined
export type Filtre = {
  /** Rend ce qui peut partir maintenant. */
  ajouter(octets: Uint8Array): Uint8Array
  /** Rend ce qui restait. `coupe` : l'amont est tombé, ou le client parti. */
  finir(coupe: boolean): Uint8Array
}

const FIN_ANNONCEE = "[DONE]"
const DONNEES = /^data: ?/
/** Ligne vide, commentaire, ou champ de SSE. */
const LIGNE_CONNUE = /^(?:$|:|(?:data|event|id|retry)(?::|$))/

function lireObjet(texte: string): Objet | typeof ILLISIBLE {
  try {
    const valeur: unknown = JSON.parse(texte)
    return estObjet(valeur) ? valeur : ILLISIBLE
  } catch {
    return ILLISIBLE
  }
}

/** `undefined` : rien à lire (commentaire, battement, champ seul, fin annoncée). */
function lireEvenement(octets: Uint8Array): Objet | typeof ILLISIBLE | undefined {
  const lignes = new TextDecoder().decode(octets).split(/\r\n|\r|\n/)
  if (!lignes.every((ligne) => LIGNE_CONNUE.test(ligne))) return ILLISIBLE
  const donnees = lignes.filter((ligne) => DONNEES.test(ligne)).map((ligne) => ligne.replace(DONNEES, ""))
  const texte = donnees.join("\n").trim()
  return texte === "" || texte === FIN_ANNONCEE ? undefined : lireObjet(texte)
}

export function creerFiltreSse(surEvenement: SurEvenement): Filtre {
  let retenus: Uint8Array[] = []
  let taille = 0
  // La ligne en cours : sa longueur, et si elle ne porte qu'un retour chariot. Vide, elle ferme l'événement.
  let longueurLigne = 0
  let seulementCr = false

  /** `coupe` : l'événement est peut-être inachevé ; illisible, il est jeté, car la coupure sera signalée. */
  const fermer = (coupe = false): Uint8Array => {
    const octets = assembler(retenus)
    const demesure = taille > EVENEMENT_MAX_OCTETS
    retenus = []
    taille = 0
    const evenement = demesure ? undefined : lireEvenement(octets)
    if (evenement === undefined) return octets
    if (coupe && evenement === ILLISIBLE) return RIEN
    const remplacant = surEvenement(evenement)
    return remplacant === undefined ? octets : new TextEncoder().encode(remplacant)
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
    finir: fermer,
  }
}

/** Réponse JSON d'un seul tenant : elle passe telle quelle, et n'est montrée qu'à la fin, si elle se lit. */
export function creerFiltreJson(surReponse: (reponse: Objet) => void): Filtre {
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
      const reponse = taille <= EVENEMENT_MAX_OCTETS ? lireObjet(new TextDecoder().decode(assembler(vus))) : ILLISIBLE
      if (reponse !== ILLISIBLE) surReponse(reponse)
      return RIEN
    },
  }
}
