// kua_change: module de Kua : les consignes envoyées au modèle. Ébauche sans aucune retouche, pour voir l'essai rouge.
export const IDENTITE = "You are Kua, a coding agent working in the user's editor."

export interface Retouche {
  readonly source: string
  readonly de: string
  readonly par: string
}

export const RETOUCHES: readonly Retouche[] = []

export const pourLeModele = (texte: string, _client?: string) => texte

export const propose = (_outil: string, _client?: string) => true
