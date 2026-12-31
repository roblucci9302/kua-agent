// kua_change: fichier propre à Kua (« aucun nom technique dans le fil »).
// La phrase d'un outil sans dessin à lui, lue par le `t` que le panneau donne à kilo-ui (les phrases :
// kilo-vscode/webview-ui/src/kua/noms-gestes.ts). Sans phrase (outil inconnu ou venu d'un MCP) : son nom.
import type { UiI18n, UiI18nKey } from "../context/i18n"

export function nomOutil(outil: string, t: UiI18n["t"]): string {
  // as : la clé « kua. » n'est pas dans le dictionnaire typé de l'amont.
  const cle = `kua.outil.${outil}` as UiI18nKey
  const texte = t(cle)
  return texte === cle ? outil : texte
}
