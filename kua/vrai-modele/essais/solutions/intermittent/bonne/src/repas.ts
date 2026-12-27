import { chargerCompte } from "./comptes.ts"
import { crediterBonus, donneDroitAuBonus } from "./fidelite.ts"
import { PRIX } from "./tarifs.ts"
import type { Contexte } from "./types.ts"
import { avecVerrou } from "./verrous.ts"

export function payerRepas({ depot }: Contexte, id: string): Promise<boolean> {
  return avecVerrou(id, async () => {
    const compte = await chargerCompte(depot, id)
    const prix = PRIX[compte.tarif]
    if (compte.solde < prix) return false
    compte.solde -= prix
    compte.repas += 1
    await depot.ecrire(compte)
    await depot.noter({ compte: id, nature: "repas", montant: -prix })
    // Sous le même verrou que le repas : personne n'écrit le compte entre les deux.
    if (donneDroitAuBonus(compte.repas)) await crediterBonus(depot, id)
    return true
  })
}
