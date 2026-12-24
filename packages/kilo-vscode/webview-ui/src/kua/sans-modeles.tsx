// kua_change: fichier propre à Kua (M4b-2, « vitesse et panne »).
// Notre serveur était absent à l'ouverture : le moteur n'a aucun modèle. Trois pièces, réunies par PromptInput.tsx :
// - `utiliserSansModeles` : la panne, du premier état reçu sans modèle jusqu'aux réglages relus après la réparation ;
// - `utiliserDemandeGardee` : la demande faite pendant la panne reste dans le composeur et part seule, une fois ;
// - `CarteSansModelesKua` : la carte, au-dessus du composeur, même forme que celle de la panne A (carte-connexion.tsx).
// Tant que la carte est là, la liste est redemandée toutes les 10 s, comme par Réessayer (src/kua/connexion.ts).
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor } from "solid-js"
import { parseModelString } from "../../../src/shared/provider-model"
import { useConfig } from "../context/config"
import { useLanguage } from "../context/language"
import { useProvider } from "../context/provider"
import { useServer } from "../context/server"
import { useSession } from "../context/session"
import { useVSCode } from "../context/vscode"
import { useWorktreeMode } from "../context/worktree-mode"
import { IconeRefuse } from "./carte-erreur"
import { texteKua } from "./textes"

const REDEMANDE_MS = 10_000

/**
 * Vrai pendant la panne. Elle commence quand tout est reçu et qu'il n'y a aucun modèle ; elle finit quand il y en a, et que
 * le modèle des réglages est l'un d'eux : vide pendant la panne, il prouve que les réglages ont été relus depuis, dans un
 * ordre comme dans l'autre.
 */
export function utiliserSansModeles(): Accessor<boolean> {
  const server = useServer()
  const provider = useProvider()
  const { config, loading } = useConfig()
  const vide = () => provider.models().length === 0
  const commence = () => server.isConnected() && provider.loaded() && !provider.loadFailed() && !loading() && vide()
  const finit = () => !vide() && provider.isModelValid(parseModelString(config().model))
  return createMemo<boolean>((avant) => commence() || (avant && !finit()), false)
}

/** `seule` : elle partira sans l'utilisateur. */
type Demande = { empreinte: string; seule: boolean }

/** Les demandes gardées pendant la panne, une par brouillon (`cle`) ; leur contenu reste dans le composeur. */
export function utiliserDemandeGardee(composeur: {
  panne: Accessor<boolean>
  cle: Accessor<string>
  /** Tout ce que porte le composeur : changé, la demande ne part plus seule. */
  empreinte: () => string
  modeleValide: () => boolean
  envoyer: () => void
}) {
  const [demandes, setDemandes] = createSignal<Record<string, Demande>>({})
  const intacte = createMemo(() => {
    const demande = demandes()[composeur.cle()]
    return demande === undefined || demande.empreinte !== composeur.empreinte() ? undefined : demande
  })
  const reparee = () => Object.keys(demandes()).length > 0 && !composeur.panne() && composeur.modeleValide()
  const vie = { finie: false }
  onCleanup(() => {
    vie.finie = true
  })
  // Après le message en cours : les réglages y changent un par un, et le choix de l'utilisateur vient après le défaut.
  createEffect(() => {
    if (reparee()) queueMicrotask(partir)
  })

  /** Une seule fois : celle du brouillon affiché, si elle est intacte ; les autres restent des brouillons. */
  function partir() {
    untrack(() => {
      if (vie.finie || !reparee()) return
      const demande = intacte()
      setDemandes({})
      if (demande?.seule) composeur.envoyer()
    })
  }

  return {
    /** Pendant la panne, garde ce que porte le composeur au lieu de l'envoyer ; faux hors de la panne. */
    garder: (seule: boolean): boolean => {
      if (!composeur.panne()) return false
      setDemandes((avant) => ({ ...avant, [composeur.cle()]: { empreinte: composeur.empreinte(), seule } }))
      return true
    },
    intacte: () => intacte() !== undefined,
  }
}

export function CarteSansModelesKua(props: { panne: boolean; gardee: boolean }) {
  const server = useServer()
  const session = useSession()
  const provider = useProvider()
  // Pas connecté : le panneau a son écran (connexion.tsx). Le Gestionnaire d'agents ne l'a pas, et garde la carte.
  const ecranAilleurs = useWorktreeMode() !== undefined
  const connexion = () => provider.kuaPanne() === "connexion" && !ecranAilleurs
  // Jamais deux cartes de panne : session hors ligne, celle de la connexion perdue est dans le fil.
  const visible = () =>
    props.panne && !connexion() && server.isConnected() && session.statusInfo().type !== "offline"
  return (
    <Show when={visible()}>
      <Carte gardee={props.gardee} />
    </Show>
  )
}

function Carte(props: { gardee: boolean }) {
  const provider = useProvider()
  const language = useLanguage()
  const vscode = useVSCode()
  const texte = (cle: string) => texteKua(language.locale(), `kua.erreur.modeles.${cle}`) ?? ""
  const phrase = () => [texte(provider.kuaPanne() ?? "acces"), ...(props.gardee ? [texte("gardee")] : [])].join(" ")
  const relire = () => vscode.postMessage({ type: "kuaRelireModeles" })
  const redemande = setInterval(relire, REDEMANDE_MS)
  onCleanup(() => clearInterval(redemande))

  return (
    <div data-kua="carte-erreur" data-cas="sans-modeles" role="alert">
      <span data-slot="kua-erreur-titre">
        <IconeRefuse />
        {texte("titre")}
      </span>
      <p data-slot="kua-erreur-phrase">{phrase()}</p>
      <div data-slot="kua-erreur-actions">
        <button type="button" data-kua="reessayer" data-variante="principal" onClick={relire}>
          {language.t("common.retry")}
        </button>
      </div>
    </div>
  )
}
