// kua_change: fichier de Kua. Combien de temps l'extension attend que le moteur annonce son port.
// Appelé par services/cli-backend/server-manager.ts à la place du délai fixe de Kilo ; ne dépend pas de vscode.

/** Délai au-delà duquel l'extension abandonne le démarrage du moteur. */
export const DELAI_DERNIER_RECOURS_MS = 30_000 // comportement de Kilo 7.8.40, repris tel quel

/** Période de la vérification. */
export const INTERVALLE_VERIFICATION_MS = 1_000

export interface Horloge {
  maintenant(): number
  /** Appelle `tache` toutes les `ms` millisecondes ; rend la fonction qui arrête. */
  repeter(tache: () => void, ms: number): () => void
}

const horlogeSysteme: Horloge = {
  maintenant: () => performance.now(),
  repeter: (tache, ms) => {
    const minuterie = setInterval(tache, ms)
    return () => clearInterval(minuterie)
  },
}

type Decision = "attendre" | "abandonner" | "mort"

function decisionDemarrage(etat: { ecouleMs: number; vivant: boolean }): Decision {
  return etat.ecouleMs >= DELAI_DERNIER_RECOURS_MS ? "abandonner" : "attendre"
}

export interface Demarrage {
  /** Le moteur a annoncé son port. */
  pret: () => boolean
  /** Le processus du moteur tourne encore. */
  vivant: () => boolean
  /** Arrête le moteur et signale l'échec ; appelé au plus une fois. */
  abandonner: (ecouleMs: number) => void
  horloge?: Horloge
}

/** Surveille le démarrage du moteur ; rend la fonction qui arrête la surveillance. */
export function surveillerDemarrage(demarrage: Demarrage): () => void {
  const horloge = demarrage.horloge ?? horlogeSysteme
  const debut = horloge.maintenant()
  const arreter = horloge.repeter(() => {
    if (demarrage.pret()) {
      arreter()
      return
    }
    const ecouleMs = horloge.maintenant() - debut
    const decision = decisionDemarrage({ ecouleMs, vivant: demarrage.vivant() })
    if (decision === "attendre") return
    arreter()
    if (decision === "abandonner") demarrage.abandonner(ecouleMs)
  }, INTERVALLE_VERIFICATION_MS)
  return arreter
}
