// kua_change: fichier propre à Kua : « Arrêter » et l'état d'une commande en arrière-plan, demandés par la page.
// La page ne donne que la conversation et l'identifiant de la commande : jamais un PID ni un texte de commande. Avant
// tout arrêt, le moteur dit à quelle conversation la commande appartient.

export interface MessageArriere {
  type: string
  geste?: unknown
  sessionID?: unknown
  processID?: unknown
}

export interface ReponseArriere {
  type: "kuaArriere"
  geste: "etat" | "arreter"
  sessionID: string
  processID: string
  /** L'état dit par le moteur, ou « absente » s'il ne suit plus la commande. */
  etat?: string
  /** Faux si la commande n'est pas celle de cette conversation. */
  arretable?: boolean
  echec?: boolean
}

interface Demande {
  processID: string
  directory: string
}

interface Commande {
  sessionID: string
  status: string
}

/** Ce que Kua emploie de `client.backgroundProcess`. */
export interface MoteurArriere {
  get(demande: Demande): Promise<{ data?: Commande; response?: { status: number } }>
  stop(demande: Demande): Promise<{ data?: Commande }>
}

const INTROUVABLE = 404
const TOURNE = ["starting", "running", "ready", "stopping"]

export async function repondreArriere(
  moteur: MoteurArriere | undefined,
  message: MessageArriere,
  dossier: (session: string) => string,
): Promise<ReponseArriere | undefined> {
  const { geste, sessionID, processID } = message
  if (geste !== "etat" && geste !== "arreter") return undefined
  if (typeof sessionID !== "string" || typeof processID !== "string") return undefined
  const reponse: ReponseArriere = { type: "kuaArriere", geste, sessionID, processID }
  const rate = geste === "arreter" ? { ...reponse, echec: true } : reponse
  if (!moteur) return rate
  try {
    const demande = { processID, directory: dossier(sessionID) }
    const lu = await moteur.get(demande)
    if (lu.response?.status === INTROUVABLE) return { ...reponse, etat: "absente", arretable: false }
    if (!lu.data) return rate
    const vu = { ...reponse, etat: lu.data.status, arretable: lu.data.sessionID === sessionID }
    if (geste === "etat") return vu
    if (!vu.arretable) return { ...vu, echec: true }
    if (!TOURNE.includes(vu.etat)) return vu
    const arret = await moteur.stop(demande).catch((err: unknown) => {
      console.warn("[Kua] arrière-plan : l'arrêt a échoué :", err)
      return undefined
    })
    if (!arret?.data || TOURNE.includes(arret.data.status)) return { ...vu, echec: true }
    return { ...vu, etat: arret.data.status }
  } catch (err) {
    console.warn("[Kua] arrière-plan : l'état n'a pas pu être lu :", err)
    return rate
  }
}
