import { chargerCompte } from "./comptes.ts"
import { exigerMontant } from "./montants.ts"
import type { Contexte } from "./types.ts"
import { avecVerrou } from "./verrous.ts"

export function virer({ depot }: Contexte, de: string, vers: string, montant: number): Promise<boolean> {
  exigerMontant(montant)
  if (de === vers) throw new Error("les deux cartes sont la même")
  // Toujours dans le même ordre, pour que deux virements croisés ne s'attendent pas l'un l'autre.
  const [premier, second] = [de, vers].sort()
  return avecVerrou(premier, () =>
    avecVerrou(second, async () => {
      const source = await chargerCompte(depot, de)
      const cible = await chargerCompte(depot, vers)
      if (source.solde < montant) return false
      source.solde -= montant
      cible.solde += montant
      await depot.ecrire(source)
      await depot.ecrire(cible)
      await depot.noter({ compte: de, nature: "virement", montant: -montant })
      await depot.noter({ compte: vers, nature: "virement", montant })
      return true
    }),
  )
}
