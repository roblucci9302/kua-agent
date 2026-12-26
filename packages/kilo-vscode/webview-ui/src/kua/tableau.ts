// kua_change: fichier propre à Kua : la ligne d'un outil du tableau partagé dans la carte d'un sous-agent, où Kilo
// montrait le nom de l'outil (« board_post », « ASK to ALL »).
import { texteKua } from "./textes"

export function ligneTableau(langue: string, outil: string, entree: Record<string, unknown> = {}) {
  if (outil !== "board_read" && outil !== "board_post") return undefined
  const texte = (cle: string) => texteKua(langue, `kua.tableau.${cle}`)
  if (outil === "board_read") return { titre: texte("lire") ?? outil, sous: "" }
  const vers = typeof entree.to === "string" ? entree.to : ""
  const cible = vers === "ALL" ? texte("tous") : vers === "main" ? texte("principal") : `${texte("a") ?? ""} ${vers}`.trim()
  const genre = typeof entree.type === "string" ? (texte(`genre.${entree.type}`) ?? "") : ""
  return { titre: texte("ecrire") ?? outil, sous: `${genre} ${cible ?? ""}`.trim() }
}
