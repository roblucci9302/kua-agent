import type { Adherent } from "./types.ts"

export const ADHERENTS: readonly Adherent[] = [
  { id: "a1", nom: "Ada", formule: "petite" },
  { id: "a2", nom: "Blaise", formule: "grande" },
  { id: "a3", nom: "Chloé", formule: "grande" },
]

export function trouverAdherent(adherents: readonly Adherent[], id: string): Adherent {
  const trouve = adherents.find((adherent) => adherent.id === id)
  if (!trouve) throw new Error(`Adhérent inconnu : ${id}`)
  return trouve
}
