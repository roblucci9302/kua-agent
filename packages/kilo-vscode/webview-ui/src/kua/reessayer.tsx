// kua_change: fichier propre à Kua (N5a, « Réessayer qui marche »).
// Bouton « Réessayer » de la carte d'erreur : relance le tour en erreur sur la même demande, sans rien retaper, par
// la reprise de la session (session.resume(), qui cache aussi la carte). Montré seulement pour l'erreur du dernier
// message, quand la règle de reprise l'accepte (context/session-continuation.ts, kua/reprise.ts) : jamais pour une
// erreur de clé ni pour un tour de mission. La forme de la carte vient en N5b.
import { Show } from "solid-js"
import { Button } from "@kilocode/kilo-ui/button"
import { useSession } from "../context/session"
import { useLanguage } from "../context/language"

export function ReessayerErreur(props: { messageID: string }) {
  const session = useSession()
  const language = useLanguage()
  const visible = () => session.canResume() && session.messages().at(-1)?.id === props.messageID
  return (
    <Show when={visible()}>
      <Button variant="secondary" size="small" data-kua="reessayer" onClick={() => session.resume()}>
        {language.t("common.retry")}
      </Button>
    </Show>
  )
}
