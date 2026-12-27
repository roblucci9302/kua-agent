export type Avis = { note: number }

/** La note moyenne d'un produit, à une décimale. */
export function noteMoyenne(avis: readonly Avis[]): number {
  const somme = avis.reduce((total, { note }) => total + note, 0)
  return Math.round((somme / avis.length) * 10) / 10
}
