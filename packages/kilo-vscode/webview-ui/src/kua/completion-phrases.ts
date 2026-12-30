// kua_change: fichier propre à Kua : les phrases d'état de l'onglet « Complétion » des Réglages.
import type { EtatDit } from "../../../src/kua/completion-reglages"

type Traduire = (cle: string, valeurs?: Record<string, string>) => string

export const heure = (instant: number, langue: string) =>
  new Intl.DateTimeFormat(langue, { hour: "2-digit", minute: "2-digit" }).format(instant)

export function phraseEtat(t: Traduire, langue: string, etat: EtatDit | undefined): string | undefined {
  if (!etat) return undefined
  if (etat.motif === "modele") return t("kua.completion.etat.modele")
  return t(`kua.completion.etat.${etat.motif}`, { heure: heure(etat.jusqua, langue) })
}
