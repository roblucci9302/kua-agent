// kua_change: fichier propre à Kua (« le plan dans la conversation »).
// Le moteur donne deux chemins : `plan`, court, depuis la racine du dépôt, et `fichier`, entier.

/** `plan` : ce que le lien et la carte ouvrent ; `affiche` : ce qu'on lit à l'écran. Rien sans plan. */
export function cheminsDuPlan(meta: Record<string, unknown>): { plan: string; affiche: string } | undefined {
  const plan = typeof meta.plan === "string" ? meta.plan : undefined
  if (!plan) return undefined
  // Le chemin court ne mène à rien quand le projet est ouvert dans un sous-dossier du dépôt.
  return { plan: typeof meta.fichier === "string" ? meta.fichier : plan, affiche: plan }
}
