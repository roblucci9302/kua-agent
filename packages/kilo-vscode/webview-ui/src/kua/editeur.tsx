// kua_change: fichier propre à Kua (M12b-3b, lot A). La carte d'accord dit pourquoi Kua demande, même quand tout est permis,
// avant de laisser l'agent changer les réglages de l'éditeur. Le moteur marque la demande (`opencode/src/kua/editeur.ts`).
import { Show } from "solid-js"
import { useLanguage } from "../context/language"
import type { PermissionRequest } from "../types/messages"
import { texteKua } from "./textes"

export function PourquoiLEditeur(props: { demande: Pick<PermissionRequest, "args"> }) {
  const language = useLanguage()
  return (
    <Show when={props.demande.args?.editorSettings === true}>
      <div data-slot="permission-hint" data-wrap data-kua="editeur">
        {texteKua(language.locale(), "kua.editeur.pourquoi")}
      </div>
    </Show>
  )
}
