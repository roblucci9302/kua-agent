// kua_change: fichier propre à Kua (« citer un passage »).
// Monté par ChatView à côté du composeur : un panneau en lecture seule n'a donc pas de bouton. Le repère caché dit à quel
// panneau il appartient (la barre latérale et la fenêtre à plusieurs agents emploient le même ChatView).
import { onCleanup, onMount } from "solid-js"
import { useLanguage } from "../context/language"
import { installerCiter } from "./citer"

export function CiterKua() {
  const language = useLanguage()
  let repere: HTMLSpanElement | undefined
  onMount(() => {
    const vue = repere?.closest<HTMLElement>(".chat-view")
    if (!vue) return
    onCleanup(
      installerCiter(vue, () => ({ texte: language.t("kua.citer.bouton"), nom: language.t("kua.citer.nom") })),
    )
  })
  return <span ref={repere} hidden data-kua="citer-repere" />
}
