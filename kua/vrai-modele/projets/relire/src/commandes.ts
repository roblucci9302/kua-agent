export type Commande = { numero: string; lignes: number }
export type Depot = { enregistrer(commande: Commande): Promise<void> }

export async function passerCommande(depot: Depot, commande: Commande): Promise<string> {
  if (commande.lignes === 0) throw new Error("Commande vide")
  depot.enregistrer(commande)
  return `Commande ${commande.numero} enregistrée`
}
