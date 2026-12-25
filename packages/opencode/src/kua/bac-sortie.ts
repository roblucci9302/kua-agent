// kua_change: module de Kua (M12a, « le bac à sable », partie F) : demander à sortir du bac, une commande à la fois.
// Ébauche : les essais d'abord.
import type { Parameters } from "@/tool/shell/prompt"
import type { Contexte } from "./bac-defaut"

export function parametresDuShell(
  parametres: typeof Parameters,
  _ici: Pick<Contexte, "plateforme" | "client">,
): typeof Parameters {
  return parametres
}
