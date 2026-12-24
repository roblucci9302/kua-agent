// kua_change: fichier propre à Kua (M6a, « se connecter à Kua »).
// Pose l'écran de connexion par-dessus toutes les vues du panneau (App.tsx). Elles restent montées, le brouillon du
// composeur avec elles, mais inertes : ni clic, ni clavier, ni lecteur d'écran. Tant que l'extension n'a pas dit si Kua est
// connecté, un fond neutre les couvre : jamais l'éclair d'un écran faux.
// Les repères `data-kua` sont le contrat du banc d'écran (kua/ecran/mesurer-coque.mjs, « Connexion par un lien »).
// Les étapes : connexion-etapes.tsx. La forme : kilo-ui/src/styles/kua/kua-connexion.css.
import { Show, batch, createEffect, createMemo, createRenderEffect, createSignal, on, onCleanup, onMount } from "solid-js"
import type { ParentComponent } from "solid-js"
import type { EtapeConnexion, EtatConnexion } from "../../../src/kua/compte-etat"
import { useVSCode } from "../context/vscode"
import { normalizeLocale } from "../context/language-utils"
import { focusPrompt } from "../utils/tab-navigation"
import { EcranConnexion } from "./connexion-etapes"

const enEtape = (etat: EtatConnexion): EtapeConnexion | undefined =>
  etat.etape === "inconnue" || etat.etape === "connecte" ? undefined : etat

export const ConnexionKua: ParentComponent = (props) => {
  const vscode = useVSCode()
  const [etat, setEtat] = createSignal<EtatConnexion>({ etape: "inconnue" })
  const [langue, setLangue] = createSignal("en")
  const libre = createMemo(() => etat().etape === "connecte")

  onCleanup(
    vscode.onMessage((message) => {
      if (message.type !== "kuaConnexionEtat") return
      batch(() => {
        setLangue(normalizeLocale(message.langue))
        // Un panneau à part (la page « Compte ») reçoit l'état réel, sans que cet écran le couvre.
        setEtat(message.ecran ? message.etat : { etape: "connecte" })
      })
    }),
  )
  onMount(() => vscode.postMessage({ type: "kuaConnexion", geste: "etat" }))

  // Un élément inerte ne prend pas le clavier : le composeur l'a manqué en s'ouvrant.
  createEffect(
    on(libre, (oui) => {
      if (oui && document.hasFocus()) focusPrompt()
    }),
  )

  /** L'attribut, posé dès la création de l'élément : la propriété ne se lit pas dans le document partout. */
  const rendreInerte = (vues: HTMLElement) => createRenderEffect(() => vues.toggleAttribute("inert", !libre()))

  return (
    <>
      <div data-kua="connexion-vues" ref={rendreInerte}>
        {props.children}
      </div>
      <Show when={etat().etape === "inconnue"}>
        <div data-kua="connexion-fond" />
      </Show>
      <Show when={enEtape(etat())}>
        {(etape) => <EcranConnexion etat={etape()} langue={langue()} dire={(message) => vscode.postMessage(message)} />}
      </Show>
    </>
  )
}
