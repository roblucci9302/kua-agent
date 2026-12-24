// kua_change: fichier propre à Kua (N5a, « Réessayer qui marche » ; forme de N5b).
// Bouton « Réessayer » de la carte d'erreur de Kua : relance le tour en erreur sur la même demande, sans rien
// retaper, par la reprise de la session (session.resume(), qui cache aussi la carte). Possible seulement pour
// l'erreur du dernier message, quand la règle de reprise l'accepte (context/session-continuation.ts,
// kua/reprise.ts) : panne épuisée ou accès refusé (401, 403), jamais la limite du jour (402) ni un tour de mission.
// Bouton principal de la carte
// (kilo-ui/src/styles/kua/kua-carte-erreur.css).
import { useSession } from "../context/session"
import { useLanguage } from "../context/language"

/** Vrai si Réessayer peut reprendre le tour fini sur le message `messageID`. */
export function reessayerPossible(session: ReturnType<typeof useSession>, messageID: string) {
  return session.canResume() && session.messages().at(-1)?.id === messageID
}

export function ReessayerErreur() {
  const session = useSession()
  const language = useLanguage()
  return (
    <button type="button" data-kua="reessayer" data-variante="principal" onClick={() => session.resume()}>
      {language.t("common.retry")}
    </button>
  )
}
