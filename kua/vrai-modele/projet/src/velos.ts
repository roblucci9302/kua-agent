export type Modele = "ville" | "electrique" | "cargo"
export type Velo = { numero: string; modele: Modele }

export const VELOS: readonly Velo[] = [
  { numero: "V-01", modele: "ville" },
  { numero: "V-02", modele: "ville" },
  { numero: "E-01", modele: "electrique" },
  { numero: "C-01", modele: "cargo" },
]
