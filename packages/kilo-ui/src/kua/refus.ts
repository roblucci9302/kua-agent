// kua_change: fichier propre à Kua (« le refus dans la langue de l'utilisateur »).
// La carte d'un outil montre l'erreur telle que le moteur l'écrit (core/src/v1/permission.ts), en anglais ; ce texte
// est aussi lu par le modèle, il n'est donc traduit qu'à l'affichage. Les phrases sont celles du panneau
// (kilo-vscode/webview-ui/src/kua/textes.ts), lues par le `t` qu'il donne à kilo-ui.
import type { UiI18n, UiI18nKey } from "../context/i18n"

const REFUS = /^The user rejected permission to use this specific tool call(?:\.$| with the following feedback: ([\s\S]*)$)/

/** Le refus dans la langue du panneau, ou undefined pour tout autre texte (et hors du panneau). */
export function traduireRefus(erreur: string, t: UiI18n["t"]): string | undefined {
  const refus = REFUS.exec(erreur)
  if (!refus) return undefined
  const message = refus[1]
  // as : les clés « kua.refus. » ne sont pas dans le dictionnaire typé de l'amont.
  const cle = (message === undefined ? "kua.refus.seul" : "kua.refus.message") as UiI18nKey
  const texte = t(cle, message === undefined ? undefined : { message })
  return texte === cle ? undefined : texte
}
