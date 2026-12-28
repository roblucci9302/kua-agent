// kua_change: fichier propre à Kua (M12a, « le bac à sable », partie F).
// Ce que la carte d'accord ajoute quand l'agent demande à sortir du bac pour une commande : la raison de l'agent,
// présentée comme la sienne, le dossier s'il n'est pas celui du projet, et, hors de la partie qui défile, la fin d'une
// longue commande : elle ne peut pas se cacher sous le bord de la carte. Un site demandé s'y lit tel qu'il s'ouvrira (M12c-2).
import { For, Show } from "solid-js"
import { useLanguage } from "../context/language"
import { displayText } from "../components/chat/permission-dock-utils"
import { finDeCommande, texteSortie, type Sortie } from "./sortie-lecture"

/** Avant la commande : ce que le clic ouvre, un site par ligne. */
export function SitesDemandes(props: { sortie: Sortie }) {
  const language = useLanguage()
  return (
    <For each={props.sortie.sites}>
      {(site) => (
        <div data-slot="permission-hint" data-wrap data-kua="sortie-site">
          {texteSortie(language.locale(), "site")} <code>{displayText(site)}</code>
        </div>
      )}
    </For>
  )
}

/** Sous la commande : où elle tourne, si ce n'est pas le projet, puis pourquoi, selon Kua et selon l'agent. */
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
      <Show when={props.sortie.persistant}>
        <div data-slot="permission-hint" data-wrap data-kua="sortie-persistant">
          {texteSortie(language.locale(), "persistant")}
        </div>
      </Show>
      <Show when={props.sortie.motif}>
        <div data-slot="permission-hint" data-wrap data-kua="sortie-motif">
          {texteSortie(language.locale(), "motif")}
        </div>
      </Show>
      {/* Quand Kua demande de lui-même, ou pour un site, l'agent n'avait pas de raison à donner : ne pas le lui reprocher. */}
      <Show when={props.sortie.raison || !(props.sortie.motif || props.sortie.sites)}>
        <div data-slot="permission-hint" data-wrap data-kua="sortie-raison">
          <Show when={props.sortie.raison} fallback={texteSortie(language.locale(), "sansRaison")}>
            {(raison) => (
              <>
                {texteSortie(language.locale(), props.sortie.sites ? "description" : "raison")} <q>{displayText(raison())}</q>
              </>
            )}
          </Show>
        </div>
      </Show>
    </>
  )
}

/** Sur la carte de git : la description, écrite par l'agent, dite comme la sienne. `texte` est déjà rendu visible. */
export function DescriptionDeLAgent(props: { texte: string }) {
  const language = useLanguage()
  return (
    <div data-slot="permission-hint" data-wrap data-kua="description-agent">
      {texteSortie(language.locale(), "description")} <q>{props.texte}</q>
    </div>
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
