// kua_change: module de Kua : le texte système commun à tous les projets part dans son propre bloc.
//
// La mémoire d'Anthropic se relit jusqu'à un repère, et `ProviderTransform` en pose un sur chacun des deux premiers
// messages système. Joint au texte du projet et du jour, le commun (âme et consignes de l'agent ou du modèle) changeait
// avec eux : il était réécrit à chaque projet et jamais relu.
import type { Provider } from "@/provider/provider"

/**
 * Coupe `system`, en place, en deux blocs : `commun` puis le reste, au saut de ligne près le même texte. Seulement pour
 * la bibliothèque d'Anthropic avec des repères explicites : d'autres IA refusent un second message système. Sinon, ou
 * si une extension a réécrit le début, ou s'il n'y a rien après le commun, `system` reste tel quel.
 */
export function separerCommun(
  system: string[],
  commun: string,
  model: Provider.Model,
  options: Record<string, unknown>,
) {
  if (model.api.npm !== "@ai-sdk/anthropic" || options.cacheControl !== undefined || !commun) return
  const tout = system.join("\n")
  if (!tout.startsWith(`${commun}\n`)) return
  const reste = tout.slice(commun.length + 1)
  if (reste) system.splice(0, system.length, commun, reste)
}
