// kua_change: fichier propre à Kua (N5b, « la carte d'erreur de Kua »).
// Classe l'erreur d'un tour en trois cas, chacun avec sa phrase dans la carte de Kua (kua/carte-erreur.tsx) :
// accès refusé (APIError 401 ou 403, ou ProviderAuthError ; le cas s'appelle « cle »), panne du modèle (la règle de
// reprise de N5a, kua/reprise.ts : erreur que le moteur a réessayée jusqu'à épuisement) et autre erreur. L'accès passe
// d'abord. Les cas propres à Kilo (modèle payant, limite de promotion, déconnexion) sont tranchés avant, par
// ErrorDisplay, et n'arrivent pas ici ; il n'y a plus de fournisseur à connecter (M4b-3).
import type { Message } from "../types/messages"
import { panneDuModele } from "./reprise"

export type CasErreur = "panne" | "cle" | "autre"

const STATUTS_CLE_REFUSEE = [401, 403]

export function casErreur(error: Message["error"]): CasErreur {
  if (error?.name === "ProviderAuthError") return "cle"
  const status = error?.name === "APIError" ? error.data?.statusCode : undefined
  if (typeof status === "number" && STATUTS_CLE_REFUSEE.includes(status)) return "cle"
  if (panneDuModele(error)) return "panne"
  return "autre"
}
