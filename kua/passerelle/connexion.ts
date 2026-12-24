// La connexion par un lien reçu par e-mail (`/compte/…`), et l'administration des invitations (`/admin/…`).
import type { Comptes, Limites } from "./comptes.ts"
import type { ServiceComptes } from "./service.ts"

export type Connexion = {
  comptes: Comptes
  service: ServiceComptes
  /** Adresse de ce serveur, mise dans les liens : celle de la demande pourrait être choisie par un attaquant. */
  adressePublique: string
  /** Sans lui, les routes d'administration n'existent pas. */
  secretAdmin?: string
  /** Reçoit le travail qui suit la réponse ; il ne rejette jamais. Un hébergeur doit rester éveillé jusqu'à sa fin. */
  apresReponse: (travail: Promise<void>) => void
  limites?: Partial<Limites>
  /** Adresse réseau du demandeur, si l'hébergeur la donne de façon sûre. */
  source?: (requete: Request) => string | undefined
}
