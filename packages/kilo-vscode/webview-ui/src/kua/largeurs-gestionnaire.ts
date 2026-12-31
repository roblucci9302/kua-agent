// kua_change: fichier de Kua. Dans le Gestionnaire d'agents, la conversation garde au moins 320 points quand un panneau
// latéral s'ouvre : le panneau se montre plus étroit, et s'il passerait sous son minimum la liste des projets se replie tant
// qu'il est ouvert. Rien n'est enregistré : la largeur choisie et le réglage de la liste reviennent avec la place.
import { createEffect, createSignal, onCleanup } from "solid-js"
import { clampPanelWidth, maxPanelWidth, MIN_PANEL_WIDTH, minPanelWidth } from "../../agent-manager/side-panel-layout"

const LARGEUR_CONVERSATION = 320

type Etat = {
  fenetre: number
  /** La largeur de la liste des projets quand elle est montrée. */
  liste: number
  /** La largeur choisie pour le panneau : peut venir d'un état enregistré abîmé. */
  voulue: unknown
  ouvert: boolean
  /** Le réglage enregistré de la liste. */
  repliee: boolean
  /** L'utilisateur a rouvert la liste que Kua avait repliée. */
  rouverte: boolean
}

export function partager({ fenetre, liste, voulue, ouvert, repliee, rouverte }: Etat) {
  const replier = ouvert && !repliee && !rouverte && fenetre - liste - LARGEUR_CONVERSATION < MIN_PANEL_WIDTH
  const dispo = Math.max(0, fenetre - (repliee || replier ? 0 : liste))
  // Trop petit pour les deux : partage à moitié.
  const plafond = Math.max(dispo - LARGEUR_CONVERSATION, Math.round(dispo / 2))
  const max = Math.min(maxPanelWidth(fenetre), plafond)
  const min = Math.min(minPanelWidth(fenetre), max)
  const panneau = Math.max(min, Math.min(clampPanelWidth(voulue, fenetre), max))
  return { replier, panneau, min, max }
}

type Liste = { collapsed: () => boolean; expand: () => void; toggle: () => void }

/** La liste telle qu'elle est montrée. La rouvrir pendant que Kua la replie est un geste de l'utilisateur, à respecter. */
export function gestesDeListe(liste: Liste, replier: () => boolean, ouvert: () => boolean, rouvrir: () => void): Liste {
  const collapsed = () => liste.collapsed() || replier()
  const expand = () => {
    if (collapsed() && ouvert()) rouvrir()
    liste.expand()
  }
  const toggle = () => (collapsed() ? expand() : liste.toggle())
  return { collapsed, expand, toggle }
}

/** Le branchement du Gestionnaire d'agents : suit la fenêtre et oublie la réouverture quand le panneau se ferme. */
export function creerPlaceGestionnaire(
  liste: Liste,
  vue: { liste: () => number; voulue: () => number; ouvert: () => boolean },
) {
  const [fenetre, setFenetre] = createSignal(window.innerWidth)
  const suivre = () => setFenetre(window.innerWidth)
  window.addEventListener("resize", suivre)
  onCleanup(() => window.removeEventListener("resize", suivre))
  const [rouverte, setRouverte] = createSignal(false)
  createEffect(() => {
    if (!vue.ouvert()) setRouverte(false)
  })
  const place = () =>
    partager({
      fenetre: fenetre(),
      liste: vue.liste(),
      voulue: vue.voulue(),
      ouvert: vue.ouvert(),
      repliee: liste.collapsed(),
      rouverte: rouverte(),
    })
  return {
    ...gestesDeListe(liste, () => place().replier, vue.ouvert, () => setRouverte(true)),
    panneau: () => place().panneau,
    min: () => place().min,
    max: () => place().max,
  }
}
