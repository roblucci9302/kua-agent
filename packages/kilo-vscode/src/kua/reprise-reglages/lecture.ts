// kua_change: fichier propre à Kua (« reprendre mes réglages »). Lire un fichier sans se fier à lui : un lien, un fichier
// énorme ou illisible est laissé, avec sa raison.
import * as fs from "node:fs"

const TAILLE_MAX = 5 * 1024 * 1024

export type Lecture =
  | { etat: "absent" }
  | { etat: "lu"; texte: string }
  | { etat: "laisse"; raison: "lien" | "gros" | "illisible" }

export function lireFichier(chemin: string): Lecture {
  try {
    const infos = fs.lstatSync(chemin)
    if (infos.isSymbolicLink()) return { etat: "laisse", raison: "lien" }
    if (!infos.isFile()) return { etat: "laisse", raison: "illisible" }
    if (infos.size > TAILLE_MAX) return { etat: "laisse", raison: "gros" }
    const texte = fs.readFileSync(chemin, "utf8")
    // Un texte qui n'est pas de l'UTF-8 serait abîmé en le réécrivant.
    if (texte.includes("\uFFFD")) return { etat: "laisse", raison: "illisible" }
    return { etat: "lu", texte }
  } catch (err) {
    const absent = err instanceof Error && "code" in err && err.code === "ENOENT"
    return absent ? { etat: "absent" } : { etat: "laisse", raison: "illisible" }
  }
}
