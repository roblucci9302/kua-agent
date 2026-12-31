// kua_change: fichier propre à Kua. La raison d'un objectif de longue durée, telle que le volet la montre.
type T = (cle: string, params?: Record<string, string | number>) => string

export function raisonObjectif(raison: string | undefined, _t: T): string | undefined {
  return raison
}
