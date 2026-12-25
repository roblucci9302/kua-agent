// Ce que montre un fil vide pendant que le style de travail se décide (« lancement rapide »).

export type Accueil = "attente" | "cadre" | "choix" | "accueil"

export function accueil(_etat: { loading: boolean; pending: boolean; onboarding: boolean }): Accueil {
  return "attente"
}
