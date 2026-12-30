// kua_change: fichier propre à Kua : ce que l'onglet « Complétion » des Réglages dit et décide, sans rien dessiner.
import type { Avis, EtatDit, ReponseCompletion } from "../../../src/kua/completion-reglages"
import type { Dire } from "./completion-textes"

export const heure = (instant: number, langue: string) =>
  new Intl.DateTimeFormat(langue, { hour: "2-digit", minute: "2-digit" }).format(instant)

export function phraseEtat(dire: Dire, langue: string, etat: EtatDit | undefined): string | undefined {
  if (!etat) return undefined
  if (etat.motif === "modele") return dire("kua.completion.etat.modele")
  return dire(`kua.completion.etat.${etat.motif}`, { heure: heure(etat.jusqua, langue) })
}

/** Après un geste : vider la saisie, et quoi expliquer. `undefined` : une simple relecture, qui ne change rien à cela. */
export function apresGeste({ geste, completion }: ReponseCompletion) {
  if (geste === "lire" || !completion.presente) return undefined
  return { vider: geste === "ecarter" && !completion.avis, avis: completion.avis }
}

export const phraseAvis = (dire: Dire, avis: Avis | undefined) => avis && dire(`kua.completion.avis.${avis}`)

/** L'onglet demandé avant la réponse est tenu, caché, pour que la page ne le quitte pas. */
export function ongletCompletion(presente: boolean | undefined, actif: string): "montre" | "cache" | "absent" {
  if (presente) return "montre"
  return presente === undefined && actif === "completion" ? "cache" : "absent"
}
