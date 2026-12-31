// kua_change: fichier propre à Kua (carnets Jupyter). Ce que la carte d'une modification d'un carnet lit dans la demande du
// moteur (`opencode/src/kilocode/tool/notebook-host.ts`), et la phrase qui dit le geste. Les textes : `noms-gestes.ts`.
import { displayLines, displayText } from "../components/chat/permission-dock-utils"
import { resolveTemplate } from "../context/language-utils"
import type { PermissionRequest } from "../types/messages"
import { texteKua } from "./textes"

const ACTIONS = ["insert", "replace", "delete", "create"] as const
const SORTES = ["code", "markdown"] as const

export interface Carnet {
  readonly action: (typeof ACTIONS)[number]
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

/** Le geste que cette carte demande ; `undefined` pour toute autre, ou mal formée : la carte ordinaire la montre. */
export function lireCarnet({ toolName, args }: Pick<PermissionRequest, "toolName" | "args">): Carnet | undefined {
  const brut: unknown = args?.carnet
  if (toolName !== "edit" || typeof brut !== "object" || brut === null) return undefined
  const lu: Record<string, unknown> = { ...brut }
  const action = ACTIONS.find((connue) => connue === lu.action)
  const chemin = estTexte(lu.path)
  if (lu.outil !== "notebook_edit" || !action || !chemin) return undefined
  const vrai = estTexte(lu.target)
  const lieu = { action, chemin: displayText(chemin), ...(vrai ? { vrai: displayText(vrai) } : {}) }
  if (action === "create") return lieu

  const cellule = typeof lu.cell === "number" && Number.isInteger(lu.cell) && lu.cell > 0 ? lu.cell : undefined
  if (cellule === undefined) return undefined
  if (action === "delete") return { ...lieu, cellule }

  const sorte = SORTES.find((connue) => connue === lu.kind)
  const texte = estTexte(lu.source)
  if (!sorte || texte === undefined) return undefined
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
  })
}
