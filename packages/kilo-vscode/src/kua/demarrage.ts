// kua_change: fichier de Kua. Combien de temps l'extension attend que le moteur soit prêt.
// Appelé par services/cli-backend/server-manager.ts à la place du délai fixe de Kilo ; ne dépend pas de vscode.

/**
 * Dernier recours : un moteur vivant mais muet depuis 5 minutes est arrêté. Avant, on l'attend :
 * sur un Mac lent dont la mémoire d'échange est pleine, il a mis plus de 30 s (09/12/2026).
 */
export const DELAI_DERNIER_RECOURS_MS = 5 * 60_000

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

// "mort" : le processus est sorti ; server-manager.ts a déjà signalé l'échec à sa sortie.
function decisionDemarrage(etat: { ecouleMs: number; vivant: boolean }): Decision {
  if (!etat.vivant) return "mort"
  if (etat.ecouleMs >= DELAI_DERNIER_RECOURS_MS) return "abandonner"
  return "attendre"
}

export interface Demarrage {
  /** Le moteur est prêt : port annoncé et jeton remis. */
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
