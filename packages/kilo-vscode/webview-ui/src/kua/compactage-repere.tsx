// kua_change: fichier propre à Kua : le repère du fil à l'endroit où la conversation a été résumée.
import { type Component, createMemo } from "solid-js"
import { useLanguage } from "../context/language"
import { useSession } from "../context/session"
import type { Message } from "../types/messages"
import { etatResume } from "./compactage"
import { texteKua } from "./textes"

export const RepereCompactage: Component<{ message: Message }> = (props) => {
  const session = useSession()
  const language = useLanguage()
  const etat = createMemo(() => {
    const id = props.message.sessionID
    const statut = session.allStatusMap()[id]?.type ?? "idle"
    return etatResume(session.allMessages()[id] ?? [], props.message.id, statut !== "idle")
  })
  return (
    <div data-component="compaction-part" data-etat={etat()}>
      <div data-slot="compaction-part-divider">
        <span data-slot="compaction-part-line" />
        <span data-slot="compaction-part-label" class="text-12-regular text-text-weak">
          {texteKua(language.locale(), `kua.compactage.${etat()}`)}
        </span>
        <span data-slot="compaction-part-line" />
      </div>
    </div>
  )
}
