// Ce que montre un fil vide pendant que le style de travail se décide (« lancement rapide »).

export type Accueil = "attente" | "cadre" | "choix" | "accueil"

/**
 * « attente » : on ne sait rien encore ; « cadre » : l'accueil sans le choix du style, le temps que le moteur compte les
 * conversations ; « choix » : l'accueil avec le choix ; « accueil » : le fil vide ordinaire.
 */
export function accueil(etat: { loading: boolean; pending: boolean; onboarding: boolean }): Accueil {
  if (etat.loading) return etat.pending ? "cadre" : "attente"
  return etat.onboarding ? "choix" : "accueil"
}
