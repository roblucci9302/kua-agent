import { chargerCompte } from "./comptes.ts"
import { exigerMontant } from "./montants.ts"
import type { Contexte } from "./types.ts"
import { avecVerrou } from "./verrous.ts"

export function rembourser({ depot }: Contexte, id: string, montant: number): Promise<void> {
  exigerMontant(montant)
  return avecVerrou(id, async () => {
    const compte = await chargerCompte(depot, id)
    compte.solde += montant
    await depot.ecrire(compte)
    await depot.noter({ compte: id, nature: "remboursement", montant })
  })
}
