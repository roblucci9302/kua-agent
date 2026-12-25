// kua_change: module propre à Kua (M12b-2). Les Réglages montrent la configuration mêlée, projet compris, et Kilo
// renvoie souvent toute une branche pour en changer un point.
import type { Config } from "../types/messages"

/** Ce qu'une modification écrit chez l'utilisateur. */
export function sansRecopie(change: Partial<Config>, _vue: Config, _sienne: Config): Partial<Config> {
  return change
}
