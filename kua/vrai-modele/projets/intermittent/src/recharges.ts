import { chargerCompte } from "./comptes.ts"
import { exigerMontant } from "./montants.ts"
import type { Contexte } from "./types.ts"

export async function recharger({ depot, banque }: Contexte, id: string, montant: number): Promise<boolean> {
  exigerMontant(montant)
  const compte = await chargerCompte(depot, id)
  const { accepte } = await banque.encaisser(id, montant)
  if (!accepte) return false
  compte.solde += montant
  await depot.ecrire(compte)
  await depot.noter({ compte: id, nature: "recharge", montant })
  return true
}
