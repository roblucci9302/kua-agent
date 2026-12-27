import { chargerCompte, ouvrirCompte } from "./comptes.ts"
import { recharger } from "./recharges.ts"
import { releve } from "./releve.ts"
import { rembourser } from "./remboursements.ts"
import { payerRepas } from "./repas.ts"
import type { Contexte, Tarif } from "./types.ts"
import { virer } from "./virements.ts"

export function creerService(contexte: Contexte) {
  const { depot } = contexte
  return {
    inscrire: (id: string, nom: string, tarif: Tarif = "elementaire") => ouvrirCompte(depot, id, nom, tarif),
    recharger: (id: string, montant: number) => recharger(contexte, id, montant),
    payerRepas: (id: string) => payerRepas(contexte, id),
    rembourser: (id: string, montant: number) => rembourser(contexte, id, montant),
    virer: (de: string, vers: string, montant: number) => virer(contexte, de, vers, montant),
    solde: async (id: string) => (await chargerCompte(depot, id)).solde,
    historique: async (id: string) => releve(await depot.mouvements(id)),
  }
}
