// kua_change: fichier propre à Kua (N5b, « la carte d'erreur de Kua »).
// Carte d'erreur de Kua (maquettes Page-Pannes, panneau A, et Page-Agent-Etats, 5e colonne), rendue par
// ErrorDisplay à la place de la carte de repli de Kilo : pictogramme Refusé, un titre et une phrase de Kua par cas
// (kua/erreur.ts, kua/phrases-erreur.ts), puis le geste qui répare. Modèle très demandé, panne et accès refusé :
// Réessayer, bouton principal, quand la reprise est possible (sinon aucun bouton, et la phrase ne dit pas de
// réessayer ; il n'y a ni clé à vérifier ni réglage à ouvrir, M4b-3). Limite du jour (M6b-2) : l'heure de reprise,
// lue dans la date du message, et aucun bouton. Autre erreur : aucun bouton.
// Le texte brut du fournisseur n'est jamais affiché : il part au journal de la vue (console). Forme :
// kilo-ui/src/styles/kua/kua-carte-erreur.css.
import { Show, createEffect, createMemo } from "solid-js"
import { useSession } from "../context/session"
import { useLanguage } from "../context/language"
import type { AssistantMessage } from "@kilocode/sdk/v2"
import type { Message } from "../types/messages"
import { casErreur, gesteRefuse } from "./erreur"
import { dateDuMessage, textesErreur } from "./phrases-erreur"
import { ReessayerErreur, reessayerPossible } from "./reessayer"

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
  // as : l'erreur du SDK lue sous le type d'erreur du panneau (même forme, nom et données), comme TranscriptRow.
  const cas = createMemo(() => casErreur(props.error as Message["error"]))
  // Le refus d'une conversation à côté n'a pas de Réessayer : il referait le même.
  const reessayer = () =>
    cas() !== "autre" && cas() !== "plafond" && cas() !== "annexe" && !!props.messageID && reessayerPossible(session, props.messageID)
  const textes = createMemo(() =>
    textesErreur(cas(), {
      geste: gesteRefuse((props.error as Message["error"])?.data?.message), // as: même forme, comme pour `cas`
      bouton: reessayer(),
      cree: dateDuMessage(session.messages().find((message) => message.id === props.messageID)),
      maintenant: Date.now(),
      langue: language.locale(),
    }),
  )

  // Le détail technique, pour qui lit le journal de la vue ; jamais à l'écran.
  createEffect(() => console.warn(`[Kua] carte d'erreur (${cas()}) :`, JSON.stringify(props.error ?? null)))

  return (
    <div data-kua="carte-erreur" data-cas={cas()} role="alert">
      <span data-slot="kua-erreur-titre">
        <IconeRefuse />
        {textes().titre}
      </span>
      <p data-slot="kua-erreur-phrase">{textes().phrase}</p>
      <Show when={reessayer()}>
        <div data-slot="kua-erreur-actions">
          <ReessayerErreur />
        </div>
      </Show>
    </div>
  )
}
