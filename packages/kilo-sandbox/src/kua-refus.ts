// kua_change: module de Kua (M12c-2, « réseau filtré ») : les adresses qu'un relais a refusées, pour les dire à l'agent. Le
// relais répond comme avant ; ici, on ne fait que noter.
import { parseDestination } from "./destination"

/** Au-delà, un programme qui en essaie des centaines n'apprend rien de plus à l'agent. */
const MAX_REFUSEES = 20
/** Ce qui reste montrable quand ce n'est pas un nom de site : une adresse par son numéro, un nom mal formé. */
const MONTRABLE = /^[\w.:[\]-]{1,260}$/

/** L'adresse d'une demande, sans son chemin, qui peut porter un accès. `demande` : « site:port », ou une adresse entière. */
function adresse(demande: string) {
  const entiere = /^https?:\/\//i.test(demande) && URL.canParse(demande) ? new URL(demande) : undefined
  const nue = entiere ? `${entiere.hostname}:${entiere.port || (entiere.protocol === "https:" ? 443 : 80)}` : demande
  try {
    return parseDestination(nue).authority
  } catch {
    return MONTRABLE.test(nue) ? nue.toLowerCase() : undefined
  }
}

/** Le carnet d'un relais. `noter` reçoit chaque demande, permise ou non ; `lire` rend les dernières refusées, dans l'ordre. */
export function carnetDesRefus(permises: ReadonlySet<string>) {
  const refusees = new Set<string>()
  return {
    noter(demande: string | undefined) {
      const vue = adresse(demande ?? "")
      if (!vue || permises.has(vue)) return
      // La plus récente à la fin : un relais qui dure autant que le moteur dit ce qu'il vient de refuser.
      refusees.delete(vue)
      refusees.add(vue)
      const [ancienne] = refusees
      if (refusees.size > MAX_REFUSEES && ancienne !== undefined) refusees.delete(ancienne)
    },
    lire: (): ReadonlyArray<string> => [...refusees],
  }
}
