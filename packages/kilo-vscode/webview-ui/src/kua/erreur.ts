// kua_change: fichier propre à Kua (N5b, « la carte d'erreur de Kua »).
// Classe l'erreur d'un tour, pour la carte de Kua (kua/carte-erreur.tsx ; phrases : kua/phrases-erreur.ts) : accès
// refusé (APIError 401 ou 403, ou ProviderAuthError ; le cas s'appelle « cle »), limite du jour (M6b-2 : 402 qui porte
// l'en-tête `x-kua-erreur: kua_plafond` de notre serveur, jamais reconnu à son texte), modèle très demandé (tout 429),
// panne du modèle (la règle de N5a, kua/reprise.ts) et autre erreur. L'accès passe d'abord. Les cas propres à Kilo
// (modèle payant, limite de promotion, déconnexion) sont tranchés avant, par ErrorDisplay, et n'arrivent pas ici ; il
// n'y a plus de fournisseur à connecter (M4b-3). Au milieu d'un flux, la passerelle ne donne ni statut ni en-tête :
// c'est une panne.
import type { Message } from "../types/messages"
import { accesRefuse, panneDuModele } from "./reprise"

export type CasErreur = "plafond" | "sature" | "panne" | "cle" | "autre"

const STATUT_PAIEMENT = 402
const STATUT_TROP_DE_DEMANDES = 429
/** La marque de notre serveur (kua/passerelle/erreurs.ts). */
const EN_TETE = "x-kua-erreur"
const CODE_PLAFOND = "kua_plafond"

const marque = (entetes: unknown) => (entetes && typeof entetes === "object" ? Reflect.get(entetes, EN_TETE) : undefined)

export function casErreur(error: Message["error"]): CasErreur {
  if (error?.name === "ProviderAuthError" || accesRefuse(error)) return "cle"
  const data = error?.name === "APIError" ? error.data : undefined
  if (data?.statusCode === STATUT_PAIEMENT && marque(data.responseHeaders) === CODE_PLAFOND) return "plafond"
  if (data?.statusCode === STATUT_TROP_DE_DEMANDES) return "sature"
  if (panneDuModele(error)) return "panne"
  return "autre"
}
