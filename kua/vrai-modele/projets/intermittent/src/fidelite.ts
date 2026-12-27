import { chargerCompte } from "./comptes.ts"
import { BONUS, REPAS_PAR_BONUS } from "./tarifs.ts"
import type { Depot } from "./types.ts"

export const donneDroitAuBonus = (repas: number): boolean => repas > 0 && repas % REPAS_PAR_BONUS === 0

export async function crediterBonus(depot: Depot, id: string): Promise<void> {
  const compte = await chargerCompte(depot, id)
  compte.solde += BONUS
  await depot.ecrire(compte)
  await depot.noter({ compte: id, nature: "bonus", montant: BONUS })
}
