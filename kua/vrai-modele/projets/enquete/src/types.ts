export type Formule = "petite" | "grande"
export type Adherent = { id: string; nom: string; formule: Formule }
export type Moyen = "carte" | "virement" | "especes"
/** `recu` : "2027-05-14", ou "2027-05-14T18:30" quand l'heure est connue. Montants en centimes. */
export type Paiement = { adherent: string; centimes: number; recu: string; moyen: Moyen }
export type Periode = { debut: string; fin: string }
