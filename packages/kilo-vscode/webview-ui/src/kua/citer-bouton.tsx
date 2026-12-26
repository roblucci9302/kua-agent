// kua_change: fichier propre à Kua (« citer un passage »).
// Monté par ChatView à côté du composeur : un panneau en lecture seule n'a donc pas de bouton. Le repère caché dit à quel
// panneau il appartient (la barre latérale et la fenêtre à plusieurs agents emploient le même ChatView).
import { onCleanup, onMount } from "solid-js"
import { useLanguage } from "../context/language"
import { installerCiter } from "./citer"
import { texteKua } from "./textes"

export function CiterKua() {
  const language = useLanguage()
  let repere: HTMLSpanElement | undefined
  onMount(() => {
    const vue = repere?.closest<HTMLElement>(".chat-view")
    if (!vue) return
    // Les clés « kua. » sont propres à Kua : lues par texteKua, jamais par le `t` de Kilo, dont un essai cherche les clés.
    const dire = (cle: string) => texteKua(language.locale(), cle) ?? ""
    onCleanup(installerCiter(vue, () => ({ texte: dire("kua.citer.bouton"), nom: dire("kua.citer.nom") })))
  })
  return <span ref={repere} hidden data-kua="citer-repere" />
}
