// kua_change: fichier propre à Kua (« mémoire discrète »).
// Après chaque réponse, l'IA travaille pour la mémoire (packages/kilo-memory/src/effect/capture.ts). Sa réponse est parfois
// mal formée. Résumé raté : un résumé de secours est gardé, rien à dire. Tri raté : rien n'est retenu, l'utilisateur doit
// le savoir ; une seule bulle par panneau, car elle couvre la saisie. Les deux laissent une trace au journal.
import { t } from "../services/i18n"

const dit = new WeakSet<object>()

/**
 * Rend undefined si la panne n'est pas une de ces deux-là ; sinon ce que la bulle montre, ou rien. `visible` : la
 * conversation est à l'écran ; sinon la page jetterait la seule bulle.
 */
export function reponseMalFormee(panneau: object, type: unknown, raison: unknown, visible: boolean) {
  if (type !== "memory.error" || (raison !== "digest parse_error" && raison !== "consolidate parse_error"))
    return undefined
  console.warn("[Kua] mémoire : la réponse de l'IA était mal formée :", raison)
  if (raison === "digest parse_error" || !visible || dit.has(panneau)) return { detail: undefined }
  dit.add(panneau)
  return { detail: { type: "error", message: t("kua.memoire.rien"), reason: raison } }
}
