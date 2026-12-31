// kua_change: fichier propre à Kua. La demande de fusion dans le panneau Agents : quand la proposer, et quel texte de
// textes.ts nomme son état et sa revue.
import type { PRStatus } from "../types/messages"

/** Une copie qui n'a pas encore de demande, et qui est toujours là. */
export function peutCreerDemande(ligne: { onCreatePR?: () => void; pr?: PRStatus; stale?: boolean }): boolean {
  return ligne.onCreatePR !== undefined && !ligne.pr && !ligne.stale
}

export const etatDemande = (etat: PRStatus["state"]) => `kua.fusion.etat.${etat}`

const REVUES = new Set(["approved", "changes_requested", "commented"])

export const revueDemande = (revue: string) => `kua.fusion.revue.${REVUES.has(revue) ? revue : "pending"}`
