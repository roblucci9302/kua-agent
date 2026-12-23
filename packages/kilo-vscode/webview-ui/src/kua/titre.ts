// kua_change: fichier propre à Kua (« le titre de session par défaut »).
// Tant que le modèle n'a pas donné de titre, le moteur écrit « New session - <date ISO> », ou « Child session - … »
// pour une sous-session, et s'en sert pour savoir s'il doit en générer un (packages/opencode/src/session/session.ts,
// isDefaultTitle) : la donnée reste telle quelle, seul l'affichage la traduit. Sans import : l'hôte s'en sert aussi.

const PAR_DEFAUT = /^(New session - |Child session - )\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/** Vrai pour le titre que le moteur écrit lui-même, et lui seul. */
export function estTitreParDefaut(titre: string): boolean {
  return PAR_DEFAUT.test(titre)
}

/** Le titre à afficher : `nouvelle` à la place du titre par défaut, tout autre titre inchangé. */
export function titreSession<T extends string | undefined>(titre: T, nouvelle: string): T | string {
  return titre !== undefined && estTitreParDefaut(titre) ? nouvelle : titre
}

/** Le titre à enregistrer après un renommage : le texte traduit, laissé tel quel, rend le titre d'origine. */
export function titreSaisi(saisi: string, titre: string, nouvelle: string): string {
  return estTitreParDefaut(titre) && saisi === nouvelle ? titre : saisi
}
