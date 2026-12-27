import type { Compte, Depot, Tarif } from "./types.ts"

export async function chargerCompte(depot: Depot, id: string): Promise<Compte> {
  const compte = await depot.lire(id)
  if (!compte) throw new Error(`compte inconnu : ${id}`)
  return compte
}

export async function ouvrirCompte(depot: Depot, id: string, nom: string, tarif: Tarif): Promise<void> {
  if (await depot.lire(id)) throw new Error(`compte déjà ouvert : ${id}`)
  await depot.ecrire({ id, nom, tarif, solde: 0, repas: 0 })
}
