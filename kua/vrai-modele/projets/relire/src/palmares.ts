export type Vente = { produit: string; quantite: number }

/** Les trois produits les plus vendus. */
export function troisMeilleures(ventes: Vente[]): string[] {
  return ventes
    .sort((a, b) => b.quantite - a.quantite)
    .slice(0, 3)
    .map(({ produit }) => produit)
}
