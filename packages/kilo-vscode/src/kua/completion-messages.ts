// kua_change: module de Kua : ce que l'onglet « Complétion » des Réglages demande à l'extension, et sa réponse. La page ne
// touche à rien elle-même ; un message qui n'a pas la forme attendue est sans effet.
import { messageCompletion } from "./completion-reglages"
import type { Avis, EtatCompletion, MessageCompletion, ReglagesCompletion, ReponseCompletion } from "./completion-reglages"
import type { Silence } from "./completion-cadence"

/** La complétion enregistrée dans cette fenêtre. */
export type Enregistree = {
  reglages: ReglagesCompletion
  silence: () => Silence | undefined
  /** Notre serveur a répondu, et aucun de ses modèles ne convient. */
  sansModele: () => boolean
}

let enregistree: Enregistree | undefined

export function annoncerCompletion(une: Enregistree) {
  enregistree = une
  return {
    dispose: () => {
      if (enregistree === une) enregistree = undefined
    },
  }
}

function agir(reglages: ReglagesCompletion, message: MessageCompletion): Avis | undefined {
  if (message.geste === "ecarter") return reglages.ecarter(message.valeur)
  const rate =
    (message.geste === "allumer" && !reglages.allumer(message.valeur)) ||
    (message.geste === "pause" && !reglages.suspendre(message.valeur)) ||
    (message.geste === "reprendre" && !reglages.reprendre()) ||
    (message.geste === "retirer" && !reglages.retirer(message.valeur))
  return rate ? "echec" : undefined
}

function lire({ reglages, silence, sansModele }: Enregistree, avis: Avis | undefined): EtatCompletion {
  const allumee = reglages.allumee()
  const pause = reglages.pause()
  // Éteinte ou en pause, rien n'est demandé : il n'y a rien à dire du service.
  const etat = allumee && !pause ? (silence() ?? (sansModele() ? { motif: "modele" as const } : undefined)) : undefined
  return {
    presente: true,
    allumee,
    ...(pause && { pause }),
    ecartes: reglages.ecartes(),
    ...(etat && { etat }),
    ...(avis && { avis }),
  }
}

export async function repondreCompletion(message: unknown, post: (reponse: ReponseCompletion) => void): Promise<true> {
  const lu = messageCompletion.safeParse(message)
  if (!lu.success) return true
  const ici = enregistree
  const completion: EtatCompletion = ici ? lire(ici, agir(ici.reglages, lu.data)) : { presente: false }
  post({ type: "kuaCompletionEtat", geste: lu.data.geste, completion })
  return true
}
