// kua_change: fichier propre à Kua (N5b, « la carte d'erreur de Kua »).
// Carte d'erreur de Kua (maquettes Page-Pannes, panneau A, et Page-Agent-Etats, 5e colonne), rendue par
// ErrorDisplay à la place de la carte de repli de Kilo : pictogramme Refusé, un titre et une phrase de Kua par cas
// (kua/erreur.ts), puis le geste qui répare. Panne : Réessayer, bouton principal, quand la reprise est possible
// (sinon aucun bouton). Clé refusée : Ouvrir les réglages, onglet des fournisseurs (message openSettingsPanel de
// Kilo, déjà employé par le panneau). Autre erreur : aucun bouton. Le texte brut du fournisseur n'est jamais
// affiché : il part au journal de la vue (console). Forme : kilo-ui/src/styles/kua/kua-carte-erreur.css.
import { Show, createEffect, createMemo } from "solid-js"
import { useSession } from "../context/session"
import { useLanguage } from "../context/language"
import { useVSCode } from "../context/vscode"
import type { AssistantMessage } from "@kilocode/sdk/v2"
import type { Message } from "../types/messages"
import { casErreur } from "./erreur"
import { texteKua } from "./textes"
import { ReessayerErreur, reessayerPossible } from "./reessayer"

const ONGLET_FOURNISSEURS = "providers"

// Pictogramme « Refusé » du design system (§ 4.12) : cercle et croix, 12 × 12, trait de la couleur `--kua-refuse`.
export function IconeRefuse() {
  return (
    <svg data-kua="refuse" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="4.9" fill="none" stroke="currentColor" stroke-width="1.3" />
      <path d="M4.4 4.4l3.2 3.2M7.6 4.4L4.4 7.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
    </svg>
  )
}

export function CarteErreurKua(props: { error: AssistantMessage["error"]; messageID?: string }) {
  const session = useSession()
  const language = useLanguage()
  const vscode = useVSCode()
  // as : l'erreur du SDK lue sous le type d'erreur du panneau (même forme, nom et données), comme TranscriptRow.
  const cas = createMemo(() => casErreur(props.error as Message["error"]))
  const texte = (cle: string) => texteKua(language.locale(), `kua.erreur.${cle}`) ?? ""
  const reessayer = () => cas() === "panne" && !!props.messageID && reessayerPossible(session, props.messageID)
  const reglages = () => cas() === "cle"

  // Le détail technique, pour qui lit le journal de la vue ; jamais à l'écran.
  createEffect(() => console.warn(`[Kua] carte d'erreur (${cas()}) :`, JSON.stringify(props.error ?? null)))

  return (
    <div data-kua="carte-erreur" data-cas={cas()} role="alert">
      <span data-slot="kua-erreur-titre">
        <IconeRefuse />
        {texte(`${cas()}.titre`)}
      </span>
      <p data-slot="kua-erreur-phrase">{texte(`${cas()}.phrase`)}</p>
      <Show when={reessayer() || reglages()}>
        <div data-slot="kua-erreur-actions">
          <Show when={reessayer()}>
            <ReessayerErreur />
          </Show>
          <Show when={reglages()}>
            <button
              type="button"
              data-kua="ouvrir-reglages"
              data-variante="secondaire"
              onClick={() => vscode.postMessage({ type: "openSettingsPanel", tab: ONGLET_FOURNISSEURS })}
            >
              {texte("reglages")}
            </button>
          </Show>
        </div>
      </Show>
    </div>
  )
}
