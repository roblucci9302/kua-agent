// kua_change: fichier propre à Kua. « Envoyer à l'agent », sous chaque réponse finie d'une conversation à côté : la réponse
// s'ajoute à la saisie de la conversation principale, sans partir. La règle : kua/annexe.ts.
import { Show, type Component } from "solid-js"
import { Button } from "@kilocode/kilo-ui/button"
import { useSession } from "../context/session"
import { useLanguage } from "../context/language"
import { useVSCode } from "../context/vscode"
import type { Part } from "../types/messages"
import { annexeAffichee, demandeDeRenvoi, texteDeLaReponse } from "./annexe"
import { texteKua } from "./textes"

export const EnvoyerALAgent: Component<{ sessionID: string; parts: readonly Part[]; copie?: string }> = (props) => {
  const session = useSession()
  const language = useLanguage()
  const vscode = useVSCode()
  const envoi = () => {
    const principale = annexeAffichee(session.sessions(), props.sessionID)
    const text = texteDeLaReponse(props.parts, props.copie)
    return principale && text ? demandeDeRenvoi(principale, { type: "appendChatBoxMessage", text }) : undefined
  }

  return (
    <Show when={envoi()}>
      {(demande) => (
        <Button
          variant="secondary"
          size="small"
          data-kua-annexe-envoyer=""
          style={{ width: "fit-content" }}
          onClick={() => vscode.postMessage(demande())}
        >
          {texteKua(language.locale(), "kua.annexe.envoyer")}
        </Button>
      )}
    </Show>
  )
}
