export type Client = { id: string; nom: string; courriel: string }
export type Article = { ref: string; libelle: string; parJour: number }
/** Montants en centimes. */
export type Location = { numero: string; clientId: string; ref: string; jours: number; rendu: boolean }
