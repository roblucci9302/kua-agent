// kua_change: fichier propre à Kua. Dans l'historique, les conversations trouvées par ce qui s'y est dit : quand demander,
// quelle réponse garder, et comment les ajouter sous les résultats par titre (SessionList.tsx).
import type { MessageRecherche, ReponseRecherche } from "../../../src/kua/recherche-conversations"
import type { ExtensionMessage, SessionInfo } from "../types/messages"

/** `cherche` : la réponse de la saisie en cours n'est pas encore là. */
export type Contenu = Pick<ReponseRecherche, "resultats" | "partiel"> & { cherche?: boolean }
type Trouve = Contenu["resultats"][number]
/** Une ligne de la liste ; `extrait` : trouvée par son contenu. */
export type Ligne = SessionInfo & { extrait?: string }

const SIGNES_MIN = 3
const ATTENTE_MS = 250
export const SANS_CONTENU: Contenu = { resultats: [], partiel: false }

/** Unique dans la page : une réponse demandée par une vue fermée ne convient à aucune autre. */
let dernier = 0

export function creerRecherche(
  poster: (message: MessageRecherche) => void,
  changer: (contenu: Contenu) => void,
  ouvrir: (id: string) => void,
  attente = ATTENTE_MS,
) {
  let courante = ""
  let numero = 0
  let attendue: string | undefined
  let prevue: ReturnType<typeof setTimeout> | undefined
  let montre = SANS_CONTENU
  const montrer = (contenu: Contenu) => {
    montre = contenu
    changer(contenu)
  }
  return {
    chercher(saisie: string) {
      const requete = saisie.trim()
      if (requete === courante) return
      courante = requete
      numero = ++dernier
      clearTimeout(prevue)
      if ([...requete].length < SIGNES_MIN) {
        if (montre !== SANS_CONTENU) montrer(SANS_CONTENU)
        return
      }
      montrer({ ...SANS_CONTENU, cherche: true })
      const envoi = numero
      prevue = setTimeout(() => poster({ type: "kuaRecherche", requete, numero: envoi }), attente)
    },
    /** Pour une conversation que la vue ne connaît pas encore : `ouvrir` est appelé quand elle est chargée. */
    ouvrir(id: string) {
      attendue = id
      poster({ type: "kuaCharger", id })
    },
    recevoir(message: ExtensionMessage) {
      if (message.type === "kuaRechercheResultats" && message.numero === numero)
        return montrer({ resultats: message.resultats, partiel: message.partiel })
      if (message.type === "kuaConversationChargee" && message.id === attendue) {
        attendue = undefined
        if (message.ok) ouvrir(message.id)
        return
      }
      if (message.type !== "sessionDeleted") return
      const restent = montre.resultats.filter((trouve) => trouve.id !== message.sessionID)
      if (restent.length < montre.resultats.length) montrer({ ...montre, resultats: restent })
    },
    fermer() {
      clearTimeout(prevue)
    },
  }
}

/** Les titres d'abord ; puis le contenu, sans doublon. Une conversation pas encore chargée garde le titre du moteur. */
export function ajouterContenu(
  titres: SessionInfo[],
  trouvees: Trouve[],
  chargees: SessionInfo[],
  permises?: ReadonlySet<string>,
): Ligne[] {
  const vues = new Set(titres.map((session) => session.id))
  const connues = new Map(chargees.map((session) => [session.id, session]))
  const suite = trouvees
    .filter((trouve) => !vues.has(trouve.id) && (!permises || permises.has(trouve.id)))
    .map(({ id, titre, extrait }) => ({
      ...(connues.get(id) ?? { id, title: titre, createdAt: "", updatedAt: "" }),
      extrait,
    }))
  return [...titres, ...suite]
}
