import type { Article, Client, Location } from "./types.ts"

export const CLIENTS: readonly Client[] = [
  { id: "c1", nom: "Ada Morel", courriel: "ada@exemple.test" },
  { id: "c2", nom: "Blaise Aubert", courriel: "blaise@exemple.test" },
  { id: "c3", nom: "Jean-Noël Le Gall", courriel: "jn@exemple.test" },
]

export const ARTICLES: readonly Article[] = [
  { ref: "T2", libelle: "Tente deux places", parJour: 900 },
  { ref: "RE", libelle: "Réchaud", parJour: 300 },
]

export const LOCATIONS: readonly Location[] = [
  { numero: "L1", clientId: "c1", ref: "T2", jours: 3, rendu: true },
  { numero: "L2", clientId: "c2", ref: "RE", jours: 2, rendu: false },
  { numero: "L3", clientId: "c1", ref: "RE", jours: 1, rendu: false },
]
