// kua_change: fichier propre à Kua (carnets Jupyter). Ce que la carte d'un carnet, modifié ou exécuté, lit dans la demande du
// moteur (`opencode/src/kilocode/tool/notebook-host.ts` et `opencode/src/kua/carnets-executer.ts`), et la phrase qui dit le
// geste. Les textes : `noms-gestes.ts`.
import { displayLines, displayText } from "../components/chat/permission-dock-utils"
import { resolveTemplate } from "../context/language-utils"
import type { PermissionRequest } from "../types/messages"
import { texteKua } from "./textes"

const ACTIONS = ["insert", "replace", "delete", "create"] as const
const SORTES = ["code", "markdown"] as const

export interface Carnet {
  readonly action: (typeof ACTIONS)[number] | "execute"
  readonly chemin: string
  /** Le vrai fichier, quand le chemin demandé passe par un lien. */
  readonly vrai?: string
  /** Comptée à partir de 1, comme à l'écran. */
  readonly cellule?: number
  readonly sorte?: (typeof SORTES)[number]
  readonly langue?: string
  /** Le texte entier de la cellule, chaque signe caché visible. */
  readonly texte?: string
}

const estTexte = (valeur: unknown) => (typeof valeur === "string" ? valeur : undefined)

/** Le geste, si c'est bien celui de cet outil : une exécution ne se lit jamais comme une modification, ni l'inverse. */
function actionDe(outil: string, lu: Record<string, unknown>): Carnet["action"] | undefined {
  if (outil === "edit" && lu.outil === "notebook_edit") return ACTIONS.find((connue) => connue === lu.action)
  const executer = outil === "notebook_execute" && lu.outil === outil && lu.action === "execute"
  return executer ? "execute" : undefined
}

/** Le geste que cette carte demande ; `undefined` pour toute autre, ou mal formée : la carte ordinaire la montre. */
export function lireCarnet({ toolName, args }: Pick<PermissionRequest, "toolName" | "args">): Carnet | undefined {
  const brut: unknown = args?.carnet
  if (typeof brut !== "object" || brut === null) return undefined
  const lu: Record<string, unknown> = { ...brut }
  const action = actionDe(toolName, lu)
  const chemin = estTexte(lu.path)
  if (!action || !chemin) return undefined
  const vrai = estTexte(lu.target)
  const lieu = { action, chemin: displayText(chemin), ...(vrai ? { vrai: displayText(vrai) } : {}) }
  if (action === "create") return lieu

  const cellule = typeof lu.cell === "number" && Number.isInteger(lu.cell) && lu.cell > 0 ? lu.cell : undefined
  if (cellule === undefined) return undefined
  if (action === "delete") return { ...lieu, cellule }

  const sorte = SORTES.find((connue) => connue === lu.kind)
  const texte = estTexte(lu.source)
  if (!sorte || texte === undefined || (action === "execute" && sorte !== "code")) return undefined
  const langue = sorte === "code" ? estTexte(lu.language)?.trim() : undefined
  return { ...lieu, cellule, sorte, texte: displayLines(texte), ...(langue ? { langue: displayText(langue) } : {}) }
}

/** Un texte de cette carte. Il n'existe que chez Kua : le dictionnaire hérité ne connaît pas ces clés. */
export const texteCarnet = (langue: string, cle: string, valeurs?: Record<string, string | number>) =>
  resolveTemplate(texteKua(langue, `kua.carnet.${cle}`) ?? "", valeurs)

/** « Ajouter une cellule de code (python) à la place 3 du carnet analyse.ipynb ». */
export function titreDuCarnet(langue: string, carnet: Carnet) {
  const { action, chemin, cellule = 0, sorte } = carnet
  const nom = sorte ? texteCarnet(langue, `sorte.${sorte}`) : ""
  return texteCarnet(langue, `carte.${action}`, {
    chemin,
    cellule,
    sorte: carnet.langue ? `${nom} (${carnet.langue})` : nom,
    langue: carnet.langue ? ` (${carnet.langue})` : "",
  })
}

/** Le titre du texte de la cellule. Avant d'exécuter, il compte les lignes : la boîte défile, et ne les montre pas toutes. */
export function titreDuTexte(langue: string, { action, texte = "" }: Carnet) {
  if (action !== "execute") return texteCarnet(langue, "texte")
  const lignes = texte.split("\n").length
  return texteCarnet(langue, lignes === 1 ? "ligne" : "lignes", { lignes })
}
