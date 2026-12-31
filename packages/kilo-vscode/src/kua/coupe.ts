/**
 * Un texte coupé perd aussi son dernier mot. Les secrets se masquent plus loin, par leur valeur entière : à cheval sur la
 * coupe, le début d'une clé ne serait plus reconnu et passerait. Sans aucun blanc, rien n'est gardé.
 */
export function sansMotEntame(texte: string): string {
  let fin = texte.length
  while (fin > 0 && !/\s/.test(texte[fin - 1] ?? "")) fin--
  return texte.slice(0, fin)
}
