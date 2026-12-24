// kua_change: module de Kua (M6a, « se connecter à Kua » ; M6b, « se déconnecter ») : ce que l'extension et les panneaux se
// disent de la connexion, et rien de plus. Ni la tentative, ni le vérificateur, ni le code, ni le jeton n'y ont de place.
// Types seuls : les panneaux les importent.
//
// CONTRAT DE LA PAGE « COMPTE » (Réglages et panneau du profil), tenu par compte-panneau.ts :
// - en paraissant, elle envoie `{ type: "kuaConnexion", geste: "compte" }`. Elle reçoit aussitôt `kuaConnexionEtat`, puis un
//   autre à chaque changement, d'où qu'il vienne : ce geste, une autre fenêtre, notre serveur. Le redemander ne coûte rien ;
// - `etat.etape === "connecte" && etat.session` : Kua est connecté. `etat.courriel` est l'adresse à montrer, absente d'un
//   accès rangé avant M6b. Le bouton envoie `{ type: "kuaConnexion", geste: "deconnecter" }` : rien à confirmer, rien à
//   attendre, aucune erreur possible ; l'état « adresse » arrive tout de suite, réseau ou pas ;
// - `etat.etape === "connecte"` sans `session` : aucune adresse de serveur, donc ni compte ni bouton ;
// - toute autre étape : pas connecté. L'écran de connexion est dans le panneau de l'agent, pas dans cette page.
// Le panneau principal envoie `etat` et non `compte` : à un panneau à part, `etat` répond toujours « connecte », sans plus.
// Le Gestionnaire d'agents n'a pas l'écran : s'il veut savoir qu'on s'est déconnecté, il envoie `compte` lui aussi.
// Un panneau de sous-agent, qui monte l'écran sans devoir le montrer, n'envoie jamais `compte`.

/** `adresse` : mal écrite. `serveur` : injoignable, ou une réponse inutilisable. */
export type ErreurConnexion = "adresse" | "serveur"

export type EtapeConnexion = {
  /** Saisir son adresse ; ouvrir le lien reçu ; lien qui ne vaut plus rien. */
  etape: "adresse" | "lien" | "expire"
  /** L'adresse e-mail saisie. */
  adresse: string
  erreur?: ErreurConnexion
  /** Pourquoi l'écran est revenu de lui-même : notre serveur a fermé la session. Ce n'est pas une erreur de saisie. */
  raison?: "fermee"
  /** Une demande est en route : aucun geste n'est pris. */
  occupe?: boolean
  /** Le lien est arrivé, mais le serveur n'a pas répondu : on peut rejouer l'échange. */
  reessayer?: boolean
  /** Avant cet instant, aucun nouveau lien ne partirait à cette adresse. */
  renvoiLe?: number
}

/** `connecte` : pas d'écran, faute aussi d'adresse de serveur ; `session` dit qu'il y a bien un accès à retirer. */
export type Connecte = { etape: "connecte"; session?: true; courriel?: string }

/** `inconnue` : le coffre n'est pas encore lu. */
export type EtatConnexion = { etape: "inconnue" } | Connecte | EtapeConnexion

/**
 * De l'extension au panneau. `langue` : celle de l'écran, que la vue n'apprend autrement qu'une fois le moteur prêt
 * (`ready`), bien après qu'il a paru. `ecran` : l'écran de connexion couvre ce panneau ; faux pour un panneau à part, dont la
 * page « Compte » reçoit le même état et dit elle-même où se connecter.
 */
export type MessageEtatConnexion = { type: "kuaConnexionEtat"; etat: EtatConnexion; langue: string; ecran: boolean }

/** Du panneau à l'extension. `etat` : le demander, ce que fait le panneau en s'ouvrant ; `compte` : voir le contrat. */
export type MessageConnexion =
  | { type: "kuaConnexion"; geste: "etat" | "compte" | "deconnecter" | "renvoyer" | "changer" | "reessayer" }
  | { type: "kuaConnexion"; geste: "envoyer"; adresse: string }
