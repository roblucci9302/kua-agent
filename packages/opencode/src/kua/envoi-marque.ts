// kua_change: fichier propre à Kua (« Envoyer maintenant »). Quel tour est arrêté pour laisser partir le message en
// attente : lu par la boucle et le processeur, qui le finissent sans le dire interrompu. La marque porte le message du
// tour : elle ne vaut plus dès que la file passe au suivant.
import { GoalState } from "@/kilocode/session/goal/state"
import { KiloSessionPromptQueue } from "@/kilocode/session/prompt-queue"
import type { MessageID, SessionID } from "@/session/schema"

const marques = new Map<SessionID, MessageID>()

/** Vrai si le tour en cours de cette conversation est celui qu'on arrête pour envoyer le message suivant. */
export function remplacee(sessionID: SessionID) {
  const cible = marques.get(sessionID)
  return cible !== undefined && cible === KiloSessionPromptQueue.active(sessionID)
}

/**
 * Marque le tour en cours, si `messageID` est le premier en attente et que ce tour n'est pas déjà arrêté. Synchrone :
 * l'appelant arrête aussitôt, pour qu'un clic tardif n'arrête jamais la réponse à ce même message.
 */
export function prendre(sessionID: SessionID, messageID: MessageID) {
  const cible = KiloSessionPromptQueue.active(sessionID)
  if (!cible || remplacee(sessionID)) return false
  if (KiloSessionPromptQueue.snapshot(sessionID)[0] !== messageID) return false
  marques.set(sessionID, cible)
  // Comme au passage de main ordinaire : une mission (/goal) continue après le message.
  if (GoalState.active(sessionID)) KiloSessionPromptQueue.markSuperseded(sessionID, cible)
  return true
}
