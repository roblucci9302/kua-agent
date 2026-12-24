// kua_change: module de Kua (M6a, « se connecter à Kua ») : ce que l'extension et l'écran de connexion se disent, et rien de
// plus. Ni la tentative, ni le vérificateur, ni le code, ni le jeton n'y ont de place. Types seuls : le panneau les importe.

/** `adresse` : mal écrite. `serveur` : injoignable, ou une réponse inutilisable. */
export type ErreurConnexion = "adresse" | "serveur"

export type EtapeConnexion = {
  /** Saisir son adresse ; ouvrir le lien reçu ; lien qui ne vaut plus rien. */
  etape: "adresse" | "lien" | "expire"
  /** L'adresse e-mail saisie. */
  adresse: string
  erreur?: ErreurConnexion
  /** Une demande est en route : aucun geste n'est pris. */
  occupe?: boolean
  /** Le lien est arrivé, mais le serveur n'a pas répondu : on peut rejouer l'échange. */
  reessayer?: boolean
  /** Avant cet instant, aucun nouveau lien ne partirait à cette adresse. */
  renvoiLe?: number
}

/** `inconnue` : le coffre n'est pas encore lu. `connecte` : pas d'écran, faute aussi d'adresse de serveur. */
export type EtatConnexion = { etape: "inconnue" } | { etape: "connecte" } | EtapeConnexion

/**
 * De l'extension au panneau. `langue` : celle de l'écran, que la vue n'apprend autrement qu'une fois le moteur prêt
 * (`ready`), bien après qu'il a paru.
 */
export type MessageEtatConnexion = { type: "kuaConnexionEtat"; etat: EtatConnexion; langue: string }

/** Du panneau à l'extension. `etat` : le demander, ce que fait le panneau en s'ouvrant. */
export type MessageConnexion =
  | { type: "kuaConnexion"; geste: "etat" | "renvoyer" | "changer" | "reessayer" }
  | { type: "kuaConnexion"; geste: "envoyer"; adresse: string }
