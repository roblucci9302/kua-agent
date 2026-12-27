// kua_change: fichier propre à Kua (M12b-1). L'erreur d'un serveur MCP, dans la langue de l'utilisateur. Le moteur écrit en
// anglais ce qu'il dit d'un serveur du projet (`opencode/src/kua/projet-textes.ts`) ; une autre cause garde son détail
// après une phrase claire.
import { resolveTemplate } from "../context/language-utils"
import { texteKua } from "./textes"

const DU_PROJET = "This MCP server comes from the project, so it only runs in the sandbox. "
const CAS = [
  ["nom", "It did not start: its name can be mistaken for one of your servers."], // avant « reseau », qui commence pareil
  ["reseau", "It did not start: "],
  ["bac", "It did not start, because the sandbox could not be set up: "],
  ["echec", "It stopped: "],
] as const

/** Le programme d'un serveur n'est pas là : ce que dit Bun, qui lance le moteur, pour un nom puis pour un chemin. */
const ABSENT = [/^Executable not found in \$PATH: "(.+)"$/, /^ENOENT: .+, posix_spawn '(.+)'$/]

const dire = (langue: string, cas: string, valeurs: Record<string, string>) =>
  resolveTemplate(texteKua(langue, `kua.serveur.${cas}`) ?? cas, valeurs)

function absent(cause: string, langue: string): string | undefined {
  const programme = ABSENT.map((motif) => motif.exec(cause)?.[1]).find(Boolean)
  return programme ? dire(langue, "absent", { programme }) : undefined
}

export function erreurServeur(erreur: string | undefined, langue: string): string | undefined {
  if (!erreur) return erreur
  const suite = erreur.startsWith(DU_PROJET) ? erreur.slice(DU_PROJET.length) : undefined
  const trouve = CAS.find(([, debut]) => suite?.startsWith(debut))
  if (!trouve) return absent(erreur, langue) ?? dire(langue, "technique", { cause: erreur })
  const [cas, debut] = trouve
  const cause = erreur.slice(DU_PROJET.length + debut.length)
  return dire(langue, cas, { cause: absent(cause, langue) ?? cause })
}

/** Le nom lu pour un bouton à croix : ce qu'il retire. */
export const retirer = (langue: string, nom: string) => dire(langue, "retirer", { nom })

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
