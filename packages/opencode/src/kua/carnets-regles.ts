// kua_change: module de Kua (carnets Jupyter) : lire un carnet suit la règle `read`, le modifier suit la règle `edit`. Une règle
// écrite pour `notebook_read` ou `notebook_edit` s'ajoute : elle peut demander ou refuser en plus, jamais lever celle des
// fichiers. Aucun import de valeur depuis `@/permission`, qui appelle ce module.
import { Wildcard } from "@opencode-ai/core/util/wildcard"
import type { PermissionV1 } from "@opencode-ai/core/v1/permission"

/** La permission des fichiers qui gouverne chaque outil des carnets. */
export const PERMISSION_DES_CARNETS: ReadonlyMap<string, string> = new Map([
  ["notebook_read", "read"],
  ["notebook_edit", "edit"],
])

/** Les règles qui nomment cet outil. `*` n'en est pas une : la règle des fichiers la compte déjà. */
const quiNomment = (outil: string, regles: PermissionV1.Ruleset) =>
  regles.filter((regle) => regle.permission !== "*" && Wildcard.match(outil, regle.permission))

/** L'outil des carnets qui pose cette demande, écrit par `tool/notebook-host.ts`. */
function outilDe(metadata: Readonly<Record<string, unknown>>) {
  const carnet = metadata["carnet"]
  if (typeof carnet !== "object" || carnet === null || !("outil" in carnet)) return undefined
  return typeof carnet.outil === "string" && PERMISSION_DES_CARNETS.has(carnet.outil) ? carnet.outil : undefined
}

/**
 * Pour une demande d'un carnet : une liste par source, ses règles ramenées à la permission des fichiers. À joindre aux listes
 * du projet, qui ne peuvent que demander ou refuser en plus.
 */
export function reglesDuCarnet(
  demande: { permission: string; metadata: Readonly<Record<string, unknown>> },
  sources: readonly PermissionV1.Ruleset[],
): PermissionV1.Ruleset[] {
  const outil = outilDe(demande.metadata)
  if (outil === undefined || PERMISSION_DES_CARNETS.get(outil) !== demande.permission) return []
  return sources
    .map((regles) => quiNomment(outil, regles).map((regle) => ({ ...regle, permission: demande.permission })))
    .filter((regles) => regles.length > 0)
}

/** Vrai quand les règles qui nomment cet outil des carnets l'interdisent partout : l'agent ne le voit alors pas. */
export function interditParSonNom(outil: string, regles: PermissionV1.Ruleset) {
  if (!PERMISSION_DES_CARNETS.has(outil)) return false
  const derniere = quiNomment(outil, regles).at(-1)
  return derniere?.pattern === "*" && derniere.action === "deny"
}
