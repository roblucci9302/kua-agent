// kua_change: module de Kua (M12a, « le bac à sable ») : les programmes que les réglages d'un projet feraient lancer.
//
// Le moteur lance les serveurs de langage hors du bac. Un dépôt téléchargé peut porter un `kilo.json` qui en nomme un :
// quand le bac est en vigueur, `lsp` et `formatter` ne viennent que des réglages de l'utilisateur. Appelé par `Config`.
import type { Info } from "@/config/config"
import { SandboxConfig } from "@/kilocode/sandbox/config"
import { concerne, contexte } from "./bac-defaut"

/** Ce que ces réglages disent des programmes ; rien d'autre n'est gardé. */
export function programmes({ lsp, formatter }: Info): Info {
  return { ...(lsp === undefined ? {} : { lsp }), ...(formatter === undefined ? {} : { formatter }) }
}

/** `reglages`, où les programmes sont ceux de `personnels` si le bac de Kua est en vigueur. */
export function sansProgrammesDuProjet(reglages: Info, personnels: Info): Info {
  if (!concerne(contexte()) || !SandboxConfig.resolve(reglages).enabled) return reglages
  const { lsp: _lsp, formatter: _formatter, ...reste } = reglages
  return { ...reste, ...programmes(personnels) }
}
