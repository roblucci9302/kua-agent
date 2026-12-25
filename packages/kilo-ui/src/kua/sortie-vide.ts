// kua_change: fichier propre à Kua (« le tutoiement », la carte de commande).
// Une commande qui n'écrit rien : le moteur met « (no output) » (tool/shell.ts), que le modèle lit aussi. Ces mots ne
// sont donc traduits qu'à l'affichage, avec le texte du panneau (kilo-vscode/webview-ui/src/kua/textes.ts).
import type { UiI18n, UiI18nKey } from "../context/i18n"

// Le signe seul, ou suivi de ce que le moteur ajoute (<shell_metadata>).
const VIDE = /^\(no output\)(?=$|\n)/

export function traduireSortieVide(sortie: string, t: UiI18n["t"]): string {
  if (!VIDE.test(sortie)) return sortie
  // as : la clé « kua. » n'est pas dans le dictionnaire typé de l'amont.
  const cle = "kua.commande.vide" as UiI18nKey
  const texte = t(cle)
  return texte === cle ? sortie : sortie.replace(VIDE, () => texte)
}
