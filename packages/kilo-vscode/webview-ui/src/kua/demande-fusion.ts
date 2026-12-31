// kua_change: fichier propre à Kua. La demande de fusion dans le panneau Agents : quand la proposer, et quel texte de
// textes.ts nomme son état et sa revue.
import type { PRStatus } from "../types/messages"

/** Une copie toujours là, sans demande en cours : fusionnée ou fermée, la sienne n'empêche pas d'en créer une autre. */
export function peutCreerDemande(ligne: { onCreatePR?: () => void; pr?: PRStatus; stale?: boolean }): boolean {
  const enCours = ligne.pr?.state === "open" || ligne.pr?.state === "draft"
  return ligne.onCreatePR !== undefined && !enCours && !ligne.stale
}

export const etatDemande = (etat: PRStatus["state"]) => `kua.fusion.etat.${etat}`

const REVUES = new Set(["approved", "changes_requested", "commented"])

export const revueDemande = (revue: string) => `kua.fusion.revue.${REVUES.has(revue) ? revue : "pending"}`
