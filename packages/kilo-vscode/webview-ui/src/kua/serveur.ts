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

/** Les refus d'enregistrer du moteur (`opencode/src/kua/siens.ts` et Kilo) ; ce que l'expression capture est le fichier. */
const REFUS = [
  [/MCP server is set by your organization/, "administrateur"],
  [/^Not saved: (?:this MCP server is defined in )?(.+?)(?:\. Edit it there| takes precedence over )/, "ailleurs"],
  [/^Not saved: (.+) could not be read back/, "relu"],
] as const

export const texteServeur = (langue: string, cas: string, fichier?: string) =>
  resolveTemplate(texteKua(langue, `kua.serveur.${cas}`) ?? cas, { fichier })

export function erreurEnregistrement(erreur: string, langue: string): string {
  const trouve = REFUS.find(([motif]) => motif.test(erreur))
  return trouve ? texteServeur(langue, trouve[1], trouve[0].exec(erreur)?.[1]) : erreur
}
