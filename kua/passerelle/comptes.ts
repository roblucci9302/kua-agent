// Qui est invité, qui est en train de se connecter, qui est connecté. En mémoire ici ; la base de l'hébergeur (M13)
// suivra la même interface. Chaque opération est atomique et tient en écritures conditionnelles, sans transaction.
// Jetons, codes et secrets de retour n'arrivent ici que par leur empreinte.
import type { Compte } from "./magasin.ts"

export type Invitation = { compte: string; essai: boolean }

/** Combien de liens on peut demander. Un envoi raté compte. */
export type Limites = {
  adresseParQuart: number
  adresseParJour: number
  totalParJour: number
  /** Tentatives qui attendent leur clic au même moment, toutes adresses réunies. */
  ouvertes: number
  /** Par adresse réseau, quand l'hébergeur la donne. */
  sourceParQuart: number
}
export type MotifRefus = "non_invitee" | "limite_adresse" | "limite_totale" | "limite_ouvertes" | "limite_source"

export type NouvelleTentative = {
  tentative: string
  adresse: string
  defi: string
  /** Empreinte du secret de retour. */
  retour: string
  source?: string
  instant: number
  echeance: number
  limites: Limites
}
/** `adresse` est celle de l'invitation : c'est à elle qu'on écrit, jamais à celle reçue. */
export type Ouverture = ({ ouverte: true; adresse: string } & Invitation) | { ouverte: false; motif: MotifRefus }
/** `ouverte` : elle attend encore son clic, et n'est pas échue. */
export type TentativeLue = { tentative: string; adresse: string; ouverte: boolean; etat?: string }
export type Echange = {
  tentative: string
  /** Condensé du vérificateur présenté. */
  defi: string
  /** Empreintes du code présenté, et du jeton à créer. */
  code: string
  jeton: string
  instant: number
  /** Fin du jeton. */
  echeance: number
}

export interface Comptes {
  /**
   * Invite, ou réinvite avec le même identifiant de compte : sinon le plafond du jour repartirait à zéro. La marque
   * « essai » ne change jamais, car elle permet d'entrer sans e-mail : `undefined` si l'adresse porte l'autre.
   */
  inviter(adresse: string, essai: boolean): Promise<Invitation | undefined>
  /** Ferme l'invitation, ses tentatives et ses jetons, ensemble. Rend le compte ; `undefined` si jamais invitée. */
  revoquer(adresse: string): Promise<string | undefined>
  /** Vérifie l'invitation et les limites, et enregistre. N'annule pas les précédentes : un tiers s'en servirait. */
  ouvrirTentative(nouvelle: NouvelleTentative): Promise<Ouverture>
  /**
   * Donne un nouveau secret de retour à la dernière tentative ouverte d'une invitation d'essai, et d'elle seule.
   * Rend l'adresse ; `undefined` sinon.
   */
  remplacerRetour(demande: { adresse: string; retour: string; instant: number }): Promise<string | undefined>
  /** Garde ce que le service de comptes demande de lui rendre au clic. */
  garderEtat(retour: string, etat: string): Promise<void>
  tentativeDuRetour(retour: string, instant: number): Promise<TentativeLue | undefined>
  /** Pose l'empreinte du code, une seule fois, si la tentative est ouverte : elle ne l'est plus après une révocation. */
  poserCode(demande: { retour: string; code: string; instant: number }): Promise<boolean>
  /** Succès : la tentative est servie, le jeton créé, le compte rendu. Échec : un de plus ; le cinquième la ferme. */
  echanger(echange: Echange): Promise<string | undefined>
  /** Rend le compte ; `undefined` si ce jeton n'était pas ouvert. */
  fermerJeton(jeton: string): Promise<string | undefined>
  compteDuJeton(jeton: string, instant: number): Promise<Compte | undefined>
}

const pasEcrit = async (): Promise<never> => {
  throw new Error("pas écrit")
}

export function creerComptesMemoire(): Comptes {
  return {
    inviter: pasEcrit,
    revoquer: pasEcrit,
    ouvrirTentative: pasEcrit,
    remplacerRetour: pasEcrit,
    garderEtat: pasEcrit,
    tentativeDuRetour: pasEcrit,
    poserCode: pasEcrit,
    echanger: pasEcrit,
    fermerJeton: pasEcrit,
    compteDuJeton: pasEcrit,
  }
}
