// kua_change: fichier propre à Kua (M12b-1). L'erreur d'un serveur MCP du projet, dans la langue de l'utilisateur. Le moteur
// l'écrit en anglais (`opencode/src/kua/projet-textes.ts`) ; toute autre erreur reste telle quelle.
import { resolveTemplate } from "../context/language-utils"
import { texteKua } from "./textes"

const DU_PROJET = "This MCP server comes from the project, so it only runs in the sandbox. "
const CAS = [
  ["nom", "It did not start: its name can be mistaken for one of your servers."], // avant « reseau », qui commence pareil
  ["reseau", "It did not start: "],
  ["bac", "It did not start, because the sandbox could not be set up: "],
  ["echec", "It stopped: "],
] as const

export function erreurServeur(erreur: string | undefined, langue: string): string | undefined {
  if (!erreur?.startsWith(DU_PROJET)) return erreur
  const suite = erreur.slice(DU_PROJET.length)
  const trouve = CAS.find(([, debut]) => suite.startsWith(debut))
  if (!trouve) return erreur
  const [cas, debut] = trouve
  return resolveTemplate(texteKua(langue, `kua.serveur.${cas}`) ?? erreur, { cause: suite.slice(debut.length) })
}
