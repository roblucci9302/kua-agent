// kua_change: module de Kua : ce que l'onglet « Complétion » des Réglages demande à l'extension, et sa réponse. La page ne
// touche à rien elle-même ; un message qui n'a pas la forme attendue est sans effet.
import { messageCompletion } from "./completion-reglages"
import type { EtatCompletion, MessageCompletion, ReglagesCompletion, ReponseCompletion } from "./completion-reglages"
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

async function agir(reglages: ReglagesCompletion, message: MessageCompletion): Promise<boolean> {
  if (message.geste === "allumer") await reglages.allumer(message.valeur)
  if (message.geste === "pause") await reglages.suspendre(message.valeur)
  if (message.geste === "reprendre") await reglages.reprendre()
  if (message.geste === "ecarter") return reglages.ecarter(message.valeur)
  if (message.geste === "retirer") await reglages.retirer(message.valeur)
  return true
}

function lire({ reglages, silence, sansModele }: Enregistree, accepte: boolean): EtatCompletion {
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
    ...(!accepte && { refus: true }),
  }
}

export async function repondreCompletion(message: unknown, post: (reponse: ReponseCompletion) => void): Promise<true> {
  const lu = messageCompletion.safeParse(message)
  if (!lu.success) return true
  const ici = enregistree
  const completion: EtatCompletion = ici ? lire(ici, await agir(ici.reglages, lu.data)) : { presente: false }
  post({ type: "kuaCompletionEtat", completion })
  return true
}
