// kua_change: fichier propre à Kua (M6b, « se déconnecter »).
// La page « Compte » (maquette Page-Compte, haut de page), à la place de la page de profil de Kilo : dans le panneau à
// part (settings/index.tsx) et dans la vue « profile » (App.tsx). Son contrat avec l'extension est en tête de
// src/kua/compte-etat.ts. Les repères `data-kua` sont le contrat du banc (kua/ecran/mesurer-coque.mjs).
// La forme : kilo-ui/src/styles/kua/kua-compte.css.
import { Show, batch, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import type { Component } from "solid-js"
import type { Connecte, EtatConnexion } from "../../../src/kua/compte-etat"
import { useVSCode } from "../context/vscode"
import { normalizeLocale } from "../context/language-utils"
import { texteKua } from "./textes"

export const PageCompteKua: Component = () => {
  const vscode = useVSCode()
  const [etat, setEtat] = createSignal<EtatConnexion>({ etape: "inconnue" })
  const [langue, setLangue] = createSignal("en")

  onCleanup(
    vscode.onMessage((message) => {
      if (message.type !== "kuaConnexionEtat") return
      batch(() => {
        setLangue(normalizeLocale(message.langue))
        setEtat(message.etat)
      })
    }),
  )
  onMount(() => vscode.postMessage({ type: "kuaConnexion", geste: "compte" }))

  /** Un accès à retirer : connecté à un serveur. */
  const session = createMemo<Connecte | undefined>(() => {
    const lu = etat()
    return lu.etape === "connecte" && lu.session ? lu : undefined
  })
  const texte = (cle: string) => texteKua(langue(), `kua.compte.${cle}`) ?? ""

  return (
    <div data-kua="compte" lang={langue()}>
      <Show when={etat().etape !== "inconnue"}>
        <h1 data-kua="compte-titre">{texte("titre")}</h1>
        <Show
          when={session()}
          fallback={
            <p data-kua="compte-absent" role="status">
              {texte("absent")}
            </p>
          }
        >
          {(compte) => (
            <div data-slot="kua-compte-ligne">
              <Show when={compte().courriel}>{(courriel) => <span data-kua="compte-courriel">{courriel()}</span>}</Show>
              <button
                data-kua="compte-deconnecter"
                type="button"
                onClick={() => vscode.postMessage({ type: "kuaConnexion", geste: "deconnecter" })}
              >
                {texte("deconnecter")}
              </button>
            </div>
          )}
        </Show>
      </Show>
    </div>
  )
}
