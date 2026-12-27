export type Tarif = "maternelle" | "elementaire" | "adulte"

export interface Compte {
  id: string
  nom: string
  tarif: Tarif
  solde: number
  repas: number
}

export interface Mouvement {
  compte: string
  nature: "recharge" | "repas" | "remboursement" | "virement" | "bonus"
  montant: number
}

export interface Depot {
  lire(id: string): Promise<Compte | undefined>
  ecrire(compte: Compte): Promise<void>
  noter(mouvement: Mouvement): Promise<void>
  mouvements(id: string): Promise<Mouvement[]>
}

export interface Banque {
  encaisser(compte: string, montant: number): Promise<{ accepte: boolean }>
}

export interface Contexte {
  depot: Depot
  banque: Banque
}
