/** `heure` : le tarif d'une heure, en centimes. */
export type Salle = { id: string; nom: string; heure: number }

export const SALLES: readonly Salle[] = [
  { id: "studio-a", nom: "Studio A", heure: 1200 },
  { id: "studio-b", nom: "Studio B", heure: 1800 },
  { id: "grande", nom: "La grande salle", heure: 3000 },
  { id: "cabine", nom: "La cabine", heure: 999 },
]
