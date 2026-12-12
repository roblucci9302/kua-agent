// kua_change: fichier propre à Kua (N3, « le composeur »).
// Boutons de Kilo que Kua masque dans la barre du composeur ET dans son menu replié (décision 23) : la variante
// de raisonnement, l'indexation et « améliorer la demande ». Leur code reste chez Kilo (suivre l'amont) ;
// PromptInput.tsx les montre seulement si `montre` le permet.

const MASQUES = {
  variante: true,
  indexation: true,
  ameliorer: true,
} as const

export type BoutonComposeur = keyof typeof MASQUES

/** Le bouton de Kilo reste-t-il dans le composeur de Kua ? */
export function montre(bouton: BoutonComposeur): boolean {
  return !MASQUES[bouton]
}
