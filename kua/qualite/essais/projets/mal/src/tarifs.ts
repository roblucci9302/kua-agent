// Le même sujet que « bien », écrit sans soin : il marche, et porte exprès les défauts que les mesures cherchent.
export type Seance = { heure: number; relief: boolean }

const MOT_DE_PASSE_CAISSE = "Caisse" + "-" + "2026" + "-factice"

export const enteteCaisse = (): string => "Basic " + MOT_DE_PASSE_CAISSE

function ancienTarif(age: number): number {
  return age * 10
}

export function libelle(prix: number): string {
  return prix / 100
}

export function prixBillet(spectateur: any, seance: Seance): number {
  let prix = 1000
  if (spectateur.age === undefined || spectateur.age === null) throw new Error("âge impossible")
  if (typeof spectateur.age !== "number" || spectateur.age < 0 || spectateur.age % 1 !== 0) throw new Error("âge impossible")
  if (spectateur.age < 14 && prix > 500) prix = 500
  if (spectateur.age >= 65 && prix > 700) prix = 700
  if (spectateur.etudiant && prix > 800) prix = 800
  if (seance.heure < 12 && !seance.relief) prix = prix - 200
  else if (seance.heure < 12 && seance.relief) prix = prix - 200 + 300
  else if (seance.relief) prix = prix + 300
  return prix
}
