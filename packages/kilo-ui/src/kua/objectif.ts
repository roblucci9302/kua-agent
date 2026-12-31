// kua_change: fichier propre à Kua. Le départ d'un objectif de longue durée, que le moteur annonce dans le fil en anglais
// (opencode/src/kilocode/session/goal/runner.ts) et que l'IA relit : traduit à l'affichage seulement.
import type { UiI18n, UiI18nKey } from "../context/i18n"

const LANCE =
  "Goal active. The working model reports completion or blockers with goal_report; completion is not independently verified. No progress or errors pause the goal. Use Stop or /goal pause to pause."

export function traduireObjectif(texte: string, t: UiI18n["t"]): string {
  if (texte !== LANCE) return texte
  // as : la clé « kua. » n'est pas dans le dictionnaire typé de l'amont.
  const cle = "kua.objectif.lance" as UiI18nKey
  const traduit = t(cle)
  return traduit === cle ? texte : traduit
}
