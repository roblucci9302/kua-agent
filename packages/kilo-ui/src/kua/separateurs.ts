// kua_change: fichier propre à Kua. La bibliothèque des différences (@pierre/diffs) écrit « N unmodified lines » et
// « Expand all » en dur, sans réglage pour les changer (utils/createSeparator, renderers/DiffHunksRenderer) : ils sont
// remplacés à l'affichage, et de nouveau à chaque fois qu'elle redessine.
import type { UiI18n, UiI18nKey } from "../context/i18n"

const LIGNES = /^(\d+) unmodified lines?$/

type Morceau = { textContent: string | null }
type Racine = { querySelectorAll: (selecteur: string) => Iterable<Morceau> | ArrayLike<Morceau> }

// as : les clés « kua. » ne sont pas dans le dictionnaire typé de l'amont.
function ecrire(morceau: Morceau, t: UiI18n["t"], cle: string, params?: { count: number }) {
  const texte = t(cle as UiI18nKey, params)
  // Une écriture identique relancerait l'observateur sans fin.
  if (texte !== cle && texte !== morceau.textContent) morceau.textContent = texte
}

export function traduireSeparateurs(racine: Racine, t: UiI18n["t"]) {
  for (const morceau of Array.from(racine.querySelectorAll("[data-unmodified-lines]"))) {
    const nombre = LIGNES.exec(morceau.textContent ?? "")?.[1]
    if (nombre !== undefined) ecrire(morceau, t, "kua.diff.lignes", { count: Number(nombre) })
  }
  for (const bouton of Array.from(racine.querySelectorAll("[data-expand-all-button]"))) {
    ecrire(bouton, t, "kua.diff.toutVoir")
  }
}

/** Traduit la racine d'une différence, puis ce qu'elle redessine (déplier, défiler). `arreter` à la fermeture. */
export function suivreSeparateurs(t: () => UiI18n["t"]) {
  let observee: Node | undefined
  let observateur: MutationObserver | undefined
  const arreter = () => {
    observateur?.disconnect()
    observateur = undefined
    observee = undefined
  }
  return {
    suivre(racine: ShadowRoot) {
      traduireSeparateurs(racine, t())
      if (observee === racine || typeof MutationObserver === "undefined") return
      arreter()
      observee = racine
      observateur = new MutationObserver(() => traduireSeparateurs(racine, t()))
      observateur.observe(racine, { childList: true, subtree: true, characterData: true })
    },
    arreter,
  }
}
