// kua_change: module de Kua (« la complétion pendant la frappe ») : ébauche, le temps d'écrire les essais.

export const DEBUT_MAX = 6_000
export const FIN_MAX = 2_000

export interface Fichier {
  readonly chemin: string
  readonly langue: string
  readonly debut: string
  readonly fin: string
}
export interface Demande extends Fichier {
  readonly balise: string
  readonly consigne: string
  readonly message: string
}

export const preparer = (fichier: Fichier): Demande => ({ ...fichier, balise: "", consigne: "", message: "" })

export const nettoyer = (reponse: string, _demande: Omit<Demande, "chemin" | "consigne" | "message"> & { coupee?: boolean }) =>
  reponse
