export type Ligne = { produit: string; quantite: number }

/** Le panier sans ses lignes à zéro. */
export function sansLesVides(lignes: readonly Ligne[]): Ligne[] {
  const restantes = [...lignes]
  for (let i = restantes.length - 1; i >= 0; i -= 1) {
    if (restantes[i].quantite === 0) restantes.splice(i, 1)
  }
  return restantes
}
