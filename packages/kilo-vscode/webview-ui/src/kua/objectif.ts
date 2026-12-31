// kua_change: fichier propre à Kua. La raison d'un objectif de longue durée, telle que le volet la montre.
type T = (cle: string, params?: Record<string, string | number>) => string

// Écrit par le moteur (session/goal/runner.ts). L'IA et ses essais le lisent : il n'est traduit qu'à l'affichage.
const ANNONCE = "Reported by the working model, not independently verified: "

export function raisonObjectif(raison: string | undefined, t: T): string | undefined {
  if (!raison?.startsWith(ANNONCE)) return raison
  return t("kua.objectif.annonce", { raison: raison.slice(ANNONCE.length) })
}
