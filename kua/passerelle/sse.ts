// Lecture d'un flux d'événements (SSE) à partir d'octets coupés n'importe où.

/** OpenAI répète consignes et outils dans son dernier événement : il peut peser autant que la demande. */
const EVENEMENT_MAX = 16 * 1024 * 1024
const DONNEES = "data:"

export type Decoupeur = { ajouter(octets: Uint8Array): void; finir(): void }

/** Appelle `surDonnees` avec le contenu de chaque événement complet, puis du dernier s'il n'est pas fermé. */
export function creerDecoupeurSse(surDonnees: (donnees: string) => void): Decoupeur {
  const decodeur = new TextDecoder()
  let attente: string[] = []
  let taille = 0
  let donnees: string[] = []

  const fermerEvenement = () => {
    const entier = donnees.join("\n")
    donnees = []
    if (entier !== "") surDonnees(entier)
  }
  const lireLigne = (brute: string) => {
    const ligne = brute.endsWith("\r") ? brute.slice(0, -1) : brute
    if (ligne === "") fermerEvenement()
    else if (ligne.startsWith(DONNEES)) donnees.push(ligne.slice(DONNEES.length).trimStart())
  }
  const ajouterTexte = (texte: string) => {
    const [suite = "", ...lignes] = texte.split("\n")
    taille += suite.length
    if (taille <= EVENEMENT_MAX) attente.push(suite)
    for (const ligne of lignes) {
      // Une ligne trop longue est ignorée : l'usage manquera, et le montant réservé restera compté.
      if (taille <= EVENEMENT_MAX) lireLigne(attente.join(""))
      attente = [ligne]
      taille = ligne.length
    }
  }

  return {
    ajouter: (octets) => ajouterTexte(decodeur.decode(octets, { stream: true })),
    finir: () => {
      ajouterTexte(`${decodeur.decode()}\n`)
      fermerEvenement()
    },
  }
}

/** Même usage pour une réponse JSON d'un seul tenant. */
export function creerDecoupeurJson(surDonnees: (donnees: string) => void): Decoupeur {
  const decodeur = new TextDecoder()
  const morceaux: string[] = []
  let taille = 0
  return {
    ajouter: (octets) => {
      taille += octets.length
      if (taille <= EVENEMENT_MAX) morceaux.push(decodeur.decode(octets, { stream: true }))
    },
    finir: () => {
      if (taille <= EVENEMENT_MAX) surDonnees(morceaux.join("") + decodeur.decode())
    },
  }
}
