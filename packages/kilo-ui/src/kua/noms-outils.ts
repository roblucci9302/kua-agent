// kua_change: fichier propre à Kua (« aucun nom technique dans le fil »).
// La phrase d'un outil sans dessin à lui, lue par le `t` que le panneau donne à kilo-ui (les phrases :
// kilo-vscode/webview-ui/src/kua/noms-gestes.ts). Sans phrase (outil inconnu ou venu d'un MCP) : son nom.
import type { UiI18n, UiI18nKey } from "../context/i18n"

export function nomOutil(outil: string, t: UiI18n["t"]): string {
  // as : la clé « kua. » n'est pas dans le dictionnaire typé de l'amont.
  const cle = `kua.outil.${outil}` as UiI18nKey
  const texte = t(cle)
  return texte === cle ? outil : texte
}

const GESTES_NAVIGATEUR = ["read", "click", "fill", "select", "press"]
const TOUCHE =
  /^(?:Enter|Tab|Escape|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Backspace|Delete|Home|End|PageUp|PageDown|Space)$/

const GESTES_CARNET = ["insert", "replace", "delete", "create"]

/** La ligne d'un carnet Jupyter : le geste, puis le carnet. Jamais le texte de la cellule. */
function gesteDuCarnet(outil: string, input: Record<string, unknown> | undefined, t: UiI18n["t"]) {
  const action = outil === "notebook_edit" ? GESTES_CARNET.find((connue) => connue === input?.action) : undefined
  // as : la clé « kua. » n'est pas dans le dictionnaire typé de l'amont.
  const title = action ? t(`kua.carnet.geste.${action}` as UiI18nKey) : nomOutil(outil, t)
  const chemin = typeof input?.path === "string" ? input.path : ""
  const net = chemin.replace(/[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]+/gu, " ").trim()
  return { title, subtitle: net || undefined, args: [] }
}

/**
 * La ligne d'un geste du navigateur : son nom, puis l'élément visé ou la touche. Aucun argument brut : ni le repère, ni le
 * texte écrit dans un champ, qui peut être secret. De même pour un carnet. Rien pour un autre outil.
 */
export function nomGeste(
  outil: string,
  input: Record<string, unknown> | undefined,
  metadata: Record<string, unknown> | undefined,
  t: UiI18n["t"],
): { title: string; subtitle: string | undefined; args: string[] } | undefined {
  if (outil === "notebook_read" || outil === "notebook_edit") return gesteDuCarnet(outil, input, t)
  if (outil !== "browser_act") return undefined
  const action = GESTES_NAVIGATEUR.find((connue) => connue === input?.action)
  // as : la clé « kua. » n'est pas dans le dictionnaire typé de l'amont.
  const title = action ? t(`kua.geste.${action}` as UiI18nKey) : nomOutil(outil, t)
  const vise = action === "press" ? input?.text : metadata?.element
  // La touche vient du modèle : seule une touche permise se montre.
  const montrable = typeof vise === "string" && (action !== "press" || TOUCHE.test(vise))
  // Le nom vient d'une page : ni signe invisible, ni sens d'écriture retourné, ni saut de ligne.
  const net = montrable ? vise.replace(/[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]+/gu, " ").trim() : ""
  return { title, subtitle: net || undefined, args: [] }
}
