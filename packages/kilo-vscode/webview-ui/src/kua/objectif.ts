// kua_change: fichier propre à Kua. La raison d'un objectif de longue durée, telle que le volet la montre.
type T = (cle: string, params?: Record<string, string | number>) => string

// Écrit par le moteur (session/goal/runner.ts). L'IA et ses essais le lisent : il n'est traduit qu'à l'affichage.
const ANNONCE = "Reported by the working model, not independently verified: "

const ARRETS: Readonly<Record<string, string>> = {
  "Work failed. Review the conversation before resuming.": "kua.objectif.echec",
  "Execution failed. Review the conversation before resuming.": "kua.objectif.panne",
  "No successful action or explicit completion report. Review the conversation before resuming.": "kua.objectif.sansAction",
  "A request was rejected or execution was blocked. Resolve the blocker before resuming.": "kua.objectif.bloque",
}

export function raisonObjectif(raison: string | undefined, t: T): string | undefined {
  if (raison && Object.hasOwn(ARRETS, raison)) return t(ARRETS[raison]!)
  if (!raison?.startsWith(ANNONCE)) return raison
  return t("kua.objectif.annonce", { raison: raison.slice(ANNONCE.length) })
}
