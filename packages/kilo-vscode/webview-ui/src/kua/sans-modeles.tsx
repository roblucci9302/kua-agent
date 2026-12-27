// kua_change: fichier propre à Kua (M4b-2, « vitesse et panne »).
// Notre serveur était absent à l'ouverture : le moteur n'a aucun modèle. Ses pièces, réunies par PromptInput.tsx :
// - `utiliserSansModeles` : la panne, du premier état reçu sans modèle jusqu'aux réglages relus après la réparation ;
// - `utiliserDemandeGardee` : la demande faite pendant la panne reste dans le composeur et part seule, une fois ;
// - `CarteSansModelesKua` : la carte, au-dessus du composeur, même forme que celle de la panne A (carte-connexion.tsx).
// Tant que la carte est là, la liste est redemandée toutes les 10 s, comme par Réessayer (src/kua/connexion.ts).
// Dans le Gestionnaire d'agents, qui n'a pas l'écran de connexion, la carte dit aussi qu'on s'est déconnecté (M6b), et
// rien n'y part tant qu'on l'est (M6b-3) : ni du composeur, ni du dialogue « Nouvelle tâche ».
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack, type Accessor } from "solid-js"
import type { EtatConnexion } from "../../../src/kua/compte-etat"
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
 * Vrai pendant la panne. Elle commence quand tout est reçu et qu'il n'y a aucun modèle, ou que l'extension dit une panne
 * et que la liste est là sans son modèle par défaut (sans raison dite, les réglages sont en chemin). Elle commence aussi
 * quand l'extension dit avoir relu sans succès (`kuaEchec`), liste ratée ou réglages jamais lus. Elle finit quand il y
 * a des modèles, et que celui des réglages est l'un d'eux : vide pendant la panne, il prouve que les réglages ont été relus
 * depuis, dans un ordre comme dans l'autre.
 */
export function utiliserSansModeles(): Accessor<boolean> {
  const server = useServer()
  const provider = useProvider()
  const { config, loading } = useConfig()
  const vide = () => provider.models().length === 0
  const sansDefaut = () => provider.kuaPanne() !== undefined && !config().model
  const recus = () => server.isConnected() && provider.loaded() && !provider.loadFailed() && !loading()
  const finit = () => !vide() && provider.isModelValid(parseModelString(config().model))
  const echec = () => server.isConnected() && provider.kuaEchec() && !finit()
  const commence = () => (recus() && (vide() || sansDefaut())) || echec()
  return createMemo<boolean>((avant) => commence() || (avant && !finit()), false)
}

/** `seule` : elle partira sans l'utilisateur. */
type Demande = { empreinte: string; seule: boolean }

/** Les demandes gardées pendant la panne ou la déconnexion, une par brouillon (`cle`) ; leur contenu reste dans le composeur. */
export function utiliserDemandeGardee(composeur: {
  panne: Accessor<boolean>
  deconnecte: Accessor<boolean>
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
  const retenir = () => composeur.panne() || composeur.deconnecte()
  const reparee = () => Object.keys(demandes()).length > 0 && !retenir() && composeur.modeleValide()
  // Déconnecté, plus aucune demande gardée ne partira seule, même celles de la panne : à la reconnexion, « connecté » est
  // annoncé avant que le moteur ait le jeton (compte.ts, `prendre`), et un envoi partirait parfois sans lui.
  createEffect(() => {
    if (!composeur.deconnecte()) return
    setDemandes((avant) =>
      Object.fromEntries(Object.entries(avant).map(([cle, demande]) => [cle, { ...demande, seule: false }])),
    )
  })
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
    /** Pendant la panne ou déconnecté, garde ce que porte le composeur au lieu de l'envoyer ; faux sinon. */
    garder: (seule: boolean): boolean => {
      if (!retenir()) return false
      const demande = { empreinte: composeur.empreinte(), seule: seule && !composeur.deconnecte() }
      setDemandes((avant) => ({ ...avant, [composeur.cle()]: demande }))
      return true
    },
    intacte: () => intacte() !== undefined,
  }
}

/**
 * Vrai quand l'extension dit que Kua n'est pas connecté. Un retrait laisse au moteur ses modèles : leur absence ne le dirait
 * pas. Seul le Gestionnaire d'agents le demande, les autres panneaux ont leur écran : il envoie « compte », ce qu'un
 * panneau de sous-agent ne doit jamais faire (contrat en tête de src/kua/compte-etat.ts).
 */
export function utiliserDeconnecte(): Accessor<boolean> {
  if (useWorktreeMode() === undefined) return () => false
  const vscode = useVSCode()
  const [etape, setEtape] = createSignal<EtatConnexion["etape"]>("inconnue")
  onCleanup(
    vscode.onMessage((message) => {
      if (message.type === "kuaConnexionEtat") setEtape(message.etat.etape)
    }),
  )
  onMount(() => vscode.postMessage({ type: "kuaConnexion", geste: "compte" }))
  return () => etape() !== "inconnue" && etape() !== "connecte"
}

/** Ce que dit le dialogue « Nouvelle tâche » quand on est déconnecté : il ne crée alors rien. */
export function AvisDeconnecteKua() {
  const language = useLanguage()
  const texte = (cle: string) => texteKua(language.locale(), `kua.erreur.modeles.${cle}`) ?? ""
  return (
    <div data-kua="carte-erreur" data-cas="deconnecte" role="alert">
      <p data-kua="dialogue-deconnecte" data-slot="kua-erreur-phrase">
        {`${texte("titre.deconnecte")}. ${texte("connexion")}`}
      </p>
    </div>
  )
}

export function CarteSansModelesKua(props: { panne: boolean; gardee: boolean; deconnecte: boolean }) {
  const server = useServer()
  const session = useSession()
  const provider = useProvider()
  // Pas connecté : le panneau a son écran (connexion.tsx). Le Gestionnaire d'agents ne l'a pas, et garde la carte.
  const ecranAilleurs = useWorktreeMode() !== undefined
  const connexion = () => provider.kuaPanne() === "connexion" && !ecranAilleurs
  // Jamais deux cartes de panne : session hors ligne, celle de la connexion perdue est dans le fil.
  const panne = () => props.deconnecte || (props.panne && !connexion())
  const visible = () => panne() && server.isConnected() && session.statusInfo().type !== "offline"
  return (
    <Show when={visible()}>
      <Carte gardee={props.gardee} deconnecte={props.deconnecte} />
    </Show>
  )
}

function Carte(props: { gardee: boolean; deconnecte: boolean }) {
  const provider = useProvider()
  const language = useLanguage()
  const vscode = useVSCode()
  const texte = (cle: string) => texteKua(language.locale(), `kua.erreur.modeles.${cle}`) ?? ""
  const cause = () => (props.deconnecte ? "connexion" : (provider.kuaPanne() ?? "acces"))
  const phrase = () => [texte(cause()), ...(props.gardee ? [texte("gardee")] : [])].join(" ")
  const relire = () => vscode.postMessage({ type: "kuaRelireModeles" })
  // Déconnecté, relire la liste ne connecterait pas : ni redemande, ni bouton.
  const redemande = setInterval(() => void (props.deconnecte || relire()), REDEMANDE_MS)
  onCleanup(() => clearInterval(redemande))

  return (
    <div data-kua="carte-erreur" data-cas="sans-modeles" role="alert">
      <span data-slot="kua-erreur-titre">
        <IconeRefuse />
        {texte(cause() === "connexion" ? "titre.deconnecte" : "titre")}
      </span>
      <p data-slot="kua-erreur-phrase">{phrase()}</p>
      <Show when={!props.deconnecte}>
        <div data-slot="kua-erreur-actions">
          <button type="button" data-kua="reessayer" data-variante="principal" onClick={relire}>
            {language.t("common.retry")}
          </button>
        </div>
      </Show>
    </div>
  )
}
