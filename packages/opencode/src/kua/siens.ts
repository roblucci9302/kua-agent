// kua_change: module de Kua (M12b-2). La configuration que le moteur donne à l'application mêle l'utilisateur et le projet.
// Quand un projet écrit des autorisations, celles de l'utilisateur seul y sont jointes, dans `siens`. Elles partent avec la
// configuration elle-même : chaque lecteur les reçoit, sans rien demander de plus.
import path from "node:path"
import { ConfigV1 } from "@opencode-ai/core/v1/config/config"
import { Schema } from "effect"
import type { Info } from "@/config/config"
import { ConfigV2Compat } from "@/config/v2-compat"
import { isRecord } from "@/util/record"
import { origine } from "./autorisations-reglages"
import { definit, enVigueur } from "./projet"

export const AvecSiens = Schema.Struct({ ...ConfigV1.Info.fields, siens: Schema.optional(ConfigV1.Info) })

export function avecSiens(config: Info): Info & { siens?: ConfigV1.Info } {
  return config.autorisations ? { ...config, siens: config.autorisations.utilisateur } : config
}

/** Ce qu'un projet écrit sans jamais l'emporter : l'utilisateur seul en décide, ou les deux listes s'ajoutent. */
const SANS_EFFET = new Set(["retention", "permission", "instructions"])

/** Ce qui, dans ce fichier de réglages, l'emporte sur un réglage de l'utilisateur, et empêche donc de l'enregistrer. */
export function quiPrime(source: string, lu: unknown): unknown {
  if (!isRecord(lu) || origine(source) !== "projet") return lu
  const reste = Object.entries(lu).filter(([cle]) => !SANS_EFFET.has(cle))
  return Object.fromEntries(reste.map(([cle, un]) => [cle, cle === "agent" || cle === "mode" ? sansPermission(un) : un]))
}

/** Ces agents, sans leurs autorisations : comme celles de `permission`, elles ne l'emportent pas sur l'utilisateur. */
function sansPermission(agents: unknown): unknown {
  if (!isRecord(agents)) return agents
  return Object.fromEntries(
    Object.entries(agents).map(([nom, agent]) => {
      if (!isRecord(agent)) return [nom, agent]
      const { permission: _permission, ...reste } = agent
      return [nom, reste]
    }),
  )
}

// --- Les serveurs MCP d'un projet -------------------------------------------------------------------

interface Affiche {
  readonly key: string
  readonly value?: unknown
  readonly global?: unknown
  readonly source: "project" | "global" | "system" | "default"
}

/**
 * Les serveurs MCP tels que les Réglages les classent. Celui que seul un projet définit est au projet, d'où qu'il vienne
 * (ancien `mcp.json`, copie principale, dossier parent), avec ce que le projet en a écrit dans `local`. Celui de
 * l'utilisateur reste le sien quand un projet en écrit un du même nom : bac en vigueur, le sien gagne en entier.
 */
export function serveursAffiches<Un extends Affiche>(liste: readonly Un[], reglages: Info): Un[] {
  return liste.map((un) => {
    const duProjet = duProjetNomme(reglages, un.key)
    if (duProjet) {
      const { definition: local } = duProjet
      return { ...un, local, source: "project", inherited: false, overridden: true, editable: true, reason: undefined }
    }
    if (un.source !== "project" || !enVigueur(reglages) || !definit(un.value)) return un
    const global = un.global !== undefined
    return { ...un, source: global ? "global" : "system", inherited: global, overridden: false }
  })
}

const duProjetNomme = ({ serveurs_du_projet: tous }: Info, nom: string) =>
  tous && Object.hasOwn(tous, nom) ? tous[nom] : undefined

const DOSSIER_DE_REGLAGES = /^\.kilo(code)?$/
const dansUnDossierDeReglages = (fichier: string) => DOSSIER_DE_REGLAGES.test(path.basename(path.dirname(fichier)))
/** Y a-t-il là une valeur à écrire ? `null` efface. */
const ecrit = (valeur: unknown): boolean =>
  isRecord(valeur) ? Object.values(valeur).some(ecrit) : valeur !== null && valeur !== undefined

/**
 * Pourquoi cet enregistrement n'a pas lieu, ou rien. Un serveur du projet ne s'écrit jamais chez l'utilisateur, quel que soit
 * l'écran qui le demande : il deviendrait le sien, hors du bac et dans tous ses projets. Seul son `enabled` le peut. Dans le
 * projet, un fichier de `.kilo` venu de la copie principale l'emporte sur un `kilo.json` à la racine : le dire, plutôt que
 * d'écrire sans effet. `cible` : le fichier où l'enregistrement irait.
 */
export function refusDeServeur(
  { scope, patch, cible }: { scope: "global" | "project"; patch: Info; cible: string },
  reglages: Info,
): { message: string; source?: string } | undefined {
  const lu = ConfigV2Compat.lower({ mcp: patch.mcp }).value
  if (!isRecord(lu) || !isRecord(lu.mcp)) return undefined
  for (const [nom, serveur] of Object.entries(lu.mcp)) {
    const duProjet = duProjetNomme(reglages, nom)
    if (!duProjet || !isRecord(serveur)) continue
    const { enabled: _enabled, ...reste } = serveur
    if (!ecrit(reste)) continue
    const { source } = duProjet
    if (scope === "global")
      return {
        message:
          "Not saved: this MCP server belongs to the open project, so it is not copied to your own settings. Edit it in the project.",
        source,
      }
    if (source !== undefined && dansUnDossierDeReglages(source) && !dansUnDossierDeReglages(cible))
      return { message: `Not saved: ${source} takes precedence over ${cible}. Edit this MCP server there.`, source }
  }
  return undefined
}
