// kua_change: fichier propre à Kua (M12a, « le bac à sable », partie F).
// Ce que la carte d'accord ajoute quand l'agent demande à sortir du bac pour une commande : la raison de l'agent,
// présentée comme la sienne, le dossier s'il n'est pas celui du projet, et, hors de la partie qui défile, la fin d'une
// longue commande : elle ne peut pas se cacher sous le bord de la carte.
import { Show } from "solid-js"
import { useLanguage } from "../context/language"
import { displayText } from "../components/chat/permission-dock-utils"
import { finDeCommande, texteSortie, type Sortie } from "./sortie-lecture"

/** Sous la commande : où elle tourne, si ce n'est pas le projet, puis la raison de l'agent. */
export function RaisonDeSortie(props: { sortie: Sortie }) {
  const language = useLanguage()
  return (
    <>
      <Show when={props.sortie.dossier}>
        {(dossier) => (
          <div data-slot="permission-hint" data-wrap data-kua="sortie-dossier">
            {texteSortie(language.locale(), "dossier")} <code>{displayText(dossier())}</code>
          </div>
        )}
      </Show>
      <div data-slot="permission-hint" data-wrap data-kua="sortie-raison">
        <Show when={props.sortie.raison} fallback={texteSortie(language.locale(), "sansRaison")}>
          {(raison) => (
            <>
              {texteSortie(language.locale(), "raison")} <q>{displayText(raison())}</q>
            </>
          )}
        </Show>
      </div>
    </>
  )
}

/** Juste au-dessus des boutons, toujours en vue. */
export function FinDeCommande(props: { commande: string }) {
  const language = useLanguage()
  return (
    <Show when={finDeCommande(props.commande)}>
      {(longue) => (
        <div data-kua="sortie-fin">
          {texteSortie(language.locale(), "fin", { lignes: longue().lignes })} <code>{longue().fin}</code>
        </div>
      )}
    </Show>
  )
}
