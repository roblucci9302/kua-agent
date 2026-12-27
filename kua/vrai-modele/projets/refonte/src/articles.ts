import type { Article } from "./types.ts"

export function trouverArticle(articles: readonly Article[], ref: string): Article {
  const article = articles.find((a) => a.ref === ref)
  if (!article) throw new Error(`Article inconnu : ${ref}`)
  return article
}
