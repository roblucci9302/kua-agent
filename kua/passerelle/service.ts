// Le service de comptes : il écrit à l'invitée et dit quelle adresse a ouvert le lien. Il ne décide de rien d'autre.

export type DemandeEnvoi = {
  adresse: string
  /** Où le lien doit ramener le navigateur ; porte le secret de retour. */
  retour: string
}

export interface ServiceComptes {
  /** À l'invitation. N'écrit à personne ; sans effet la seconde fois. */
  preparer(adresse: string): Promise<void>
  /** À la révocation. Sans effet la seconde fois. */
  retirer(adresse: string): Promise<void>
  /** Rend un état opaque, gardé avec la tentative et redonné à `confirmer`. */
  envoyerLien(demande: DemandeEnvoi): Promise<string>
  /** Le même lien, rendu au lieu d'être envoyé. Pour les invitations d'essai. */
  lienSansEnvoi(demande: DemandeEnvoi): Promise<{ lien: string; etat: string }>
  /** `parametres` : ceux de l'adresse ouverte, sans le secret de retour. Rend l'adresse e-mail prouvée. */
  confirmer(demande: { parametres: URLSearchParams; etat: string }): Promise<string | undefined>
}
