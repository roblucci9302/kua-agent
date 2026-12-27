import { trouverArticle } from "./articles.ts"
import { trouverClient } from "./clients.ts"
import type { Article, Client, Location } from "./types.ts"

export function facture(clients: readonly Client[], articles: readonly Article[], location: Location): string {
  const client = trouverClient(clients, location.clientId)
  const article = trouverArticle(articles, location.ref)
  const montant = ((article.parJour * location.jours) / 100).toFixed(2).replace(".", ",")
  return `Facture de ${client.nom} : ${article.libelle}, ${location.jours} j, ${montant} €`
}
