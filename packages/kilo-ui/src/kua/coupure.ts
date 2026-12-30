// kua_change: fichier propre à Kua. L'avertissement d'une réponse coupée, que le moteur écrit dans le fil en anglais
// (opencode/src/kilocode/session/processor.ts) : traduit à l'affichage seulement.
import type { UiI18n, UiI18nKey } from "../context/i18n"

const PHRASES: Readonly<Record<string, string>> = {
  "The model hit its output limit, so this response may be incomplete.": "kua.coupee.reponse",
  "The model hit its output limit while reasoning and produced no actionable output. Try disabling reasoning or increasing the output limit.":
    "kua.coupee.reflexion",
}

export function traduireCoupure(texte: string, t: UiI18n["t"]): string {
  if (!Object.hasOwn(PHRASES, texte)) return texte
  // as : la clé « kua. » n'est pas dans le dictionnaire typé de l'amont.
  const cle = PHRASES[texte] as UiI18nKey
  const traduit = t(cle)
  return traduit === cle ? texte : traduit
}
