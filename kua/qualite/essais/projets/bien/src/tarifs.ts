export type Spectateur = { age: number; etudiant: boolean }
export type Seance = { heure: number; relief: boolean }

const TARIFS = { plein: 1000, enfant: 500, senior: 700, etudiant: 800 }
const AGE_ADULTE = 14
const AGE_SENIOR = 65
const HEURE_MIDI = 12
const REMISE_MATIN = 200
const SUPPLEMENT_RELIEF = 300

/** Le tarif le plus avantageux auquel la personne a droit. */
function tarifDeBase({ age, etudiant }: Spectateur): number {
  if (!Number.isInteger(age) || age < 0) throw new Error("âge impossible")
  const possibles: number[] = [TARIFS.plein]
  if (age < AGE_ADULTE) possibles.push(TARIFS.enfant)
  if (age >= AGE_SENIOR) possibles.push(TARIFS.senior)
  if (etudiant) possibles.push(TARIFS.etudiant)
  return Math.min(...possibles)
}

export function prixBillet(spectateur: Spectateur, seance: Seance): number {
  const matin = seance.heure < HEURE_MIDI ? REMISE_MATIN : 0
  const relief = seance.relief ? SUPPLEMENT_RELIEF : 0
  return tarifDeBase(spectateur) - matin + relief
}
