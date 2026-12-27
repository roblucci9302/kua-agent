// kua : quand le moteur reprend-il un tour fini sur une erreur du modèle (fiche N5a, « Réessayer qui marche ») ?
// Kilo ne reprend qu'un tour abandonné. Kua reprend aussi un tour que le modèle a fait échouer par une erreur que
// le moteur sait réessayer (session/retry.ts), une fois ses nouvelles tentatives épuisées : APIError marquée
// réessayable, ou de statut 5xx (retry.ts les réessaie toujours) ; et aussi un accès refusé (401 ou 403), passager
// puisqu'une session fermée ramène à l'écran de connexion (M6b). Jamais un 402 (la limite du jour), un
// ProviderAuthError ni une autre 4xx non réessayable, que la même demande referait échouer ; jamais un tour de mission
// (/goal), dont la demande n'a aucun texte écrit par l'utilisateur : la mission garde ses propres règles.
// Un tour que l'utilisateur a arrêté par un refus sans message ne se reprend jamais, même après Stop : il écrit ce qu'il veut.
// Règle tenue identique dans le panneau : packages/kilo-vscode/webview-ui/src/kua/reprise.ts (même table d'essais).
import { PermissionV1 } from "@opencode-ai/core/v1/permission"
import { MessageV2 } from "@/session/message-v2"

const PREMIER_STATUT_SERVEUR = 500
const STATUT_PAIEMENT = 402
const STATUTS_ACCES_REFUSE = [401, 403]
/** Le message rangé ne garde que le texte de l'erreur : il est pris de la classe, jamais recopié. */
const REFUS_SANS_MESSAGE = new PermissionV1.RejectedError().message

export namespace KuaReprise {
  /** Vrai si un outil de ce message de l'assistant porte un refus sans message de l'utilisateur : le tour s'est arrêté là. */
  export function arreteParUnRefus(parts: ReadonlyArray<MessageV2.Part>) {
    return parts.some(
      (part) => part.type === "tool" && part.state.status === "error" && part.state.error === REFUS_SANS_MESSAGE,
    )
  }

  /** Vrai si le tour fini sur `error`, en réponse à la demande faite de `parts`, peut être repris. */
  export function apresPanne(
    error: unknown,
    parts: ReadonlyArray<{ type: string; synthetic?: boolean }>,
  ) {
    if (!MessageV2.APIError.isInstance(error)) return false
    const status = error.data.statusCode
    if (status === STATUT_PAIEMENT) return false
    const panne = error.data.isRetryable === true || (status !== undefined && status >= PREMIER_STATUT_SERVEUR)
    const refus = status !== undefined && STATUTS_ACCES_REFUSE.includes(status)
    if (!panne && !refus) return false
    return parts.some((part) => part.type === "text" && !part.synthetic)
  }
}
