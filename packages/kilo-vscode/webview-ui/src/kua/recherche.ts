// kua_change: fichier propre à Kua. La recherche d'une liste de sessions porte sur le titre affiché (kua/titre.ts),
// pas sur la donnée : « Nouvelle » trouve « Nouvelle session ».
import fuzzysort from "fuzzysort"

export function chercherParTitre<T>(elements: T[], requete: string, titre: (element: T) => string): T[] {
  if (!requete) return elements
  return fuzzysort.go(requete.toLowerCase(), elements, { keys: [titre] }).map((resultat) => resultat.obj)
}
