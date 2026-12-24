// kua_change: module de Kua (M6a, « se connecter à Kua ») : entre un panneau (KiloProvider) et la connexion de sa fenêtre
// (compte.ts). Le panneau demande l'état en s'ouvrant, puis le reçoit à chaque changement ; ses gestes repartent d'ici.
import type { AccesDesPanneaux } from "./acces"
import type { MessageEtatConnexion } from "./compte-etat"
import { annoncerPanne, type PanneauDesModeles } from "./connexion"

export type PanneauDeConnexion = PanneauDesModeles & {
  /** Faux pour les panneaux à part (sous-agents, profil) : l'écran ne les couvre jamais. */
  ecran: boolean
  envoyer: (message: MessageEtatConnexion) => void
}

export function brancherConnexion(acces: AccesDesPanneaux | undefined, panneau: PanneauDeConnexion) {
  if (!acces) return { recevoir: () => {}, dispose: () => {} }
  const { compte } = acces
  const envoyerEtat = () => panneau.envoyer({ type: "kuaConnexionEtat", etat: compte.etat() })
  let quitter: (() => void) | undefined
  const oublierPanne = acces.surPanne(() => void annoncerPanne(acces, panneau))

  /** Le Gestionnaire d'agents n'a pas l'écran, et ne demande rien : il ne reçoit rien. */
  function donnerEtat() {
    if (!panneau.ecran) return panneau.envoyer({ type: "kuaConnexionEtat", etat: { etape: "connecte" } })
    quitter ??= compte.surEtat(envoyerEtat)
    envoyerEtat()
  }

  /** Le message vient d'une page : rien n'y est tenu pour acquis. */
  function recevoir({ geste, adresse }: { geste?: unknown; adresse?: unknown }) {
    if (geste === "etat") donnerEtat()
    if (geste === "envoyer" && typeof adresse === "string") void compte.envoyer(adresse)
    if (geste === "renvoyer") void compte.renvoyer()
    if (geste === "changer") void compte.changer()
    if (geste === "reessayer") void compte.reessayer()
  }

  return {
    recevoir,
    dispose: () => {
      quitter?.()
      oublierPanne()
    },
  }
}
