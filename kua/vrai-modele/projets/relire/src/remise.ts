const SEUIL = 10
const PART_APRES_REMISE = 0.9

export function prixAvecRemise(prixUnitaire: number, quantite: number): number {
  const total = prixUnitaire * quantite
  return quantite > SEUIL ? Math.round(total * PART_APRES_REMISE) : total
}
