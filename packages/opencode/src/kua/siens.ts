// kua_change: module de Kua (M12b-2). La configuration que le moteur donne à l'application mêle l'utilisateur et le projet.
// Quand un projet écrit des autorisations, celles de l'utilisateur seul y sont jointes, dans `siens`. Elles partent avec la
// configuration elle-même : chaque lecteur les reçoit, sans rien demander de plus.
import { existsSync, readFileSync, realpathSync } from "node:fs"
import path from "node:path"
import { concerneIci } from "@opencode-ai/core/kua/client"
import { ConfigV1 } from "@opencode-ai/core/v1/config/config"
import { Schema } from "effect"
import { parse } from "jsonc-parser"
import type { Info } from "@/config/config"
import { ConfigV2Compat } from "@/config/v2-compat"
import type { KilocodeConfigOverlay } from "@/kilocode/config/overlay"
import { McpMigrator } from "@/kilocode/mcp-migrator"
import { isRecord } from "@/util/record"
import { origine } from "./autorisations-reglages"
import { definit } from "./projet"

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

/** Les réglages lus, leurs fichiers, et les deux où la page des Réglages écrit. */
type Lieu = Pick<KilocodeConfigOverlay.Input, "directory" | "sources" | "effective"> & {
  readonly targets: Readonly<Record<KilocodeConfigOverlay.Scope, KilocodeConfigOverlay.Target>>
}

const reel = (fichier: string) => (existsSync(fichier) ? realpathSync(fichier) : fichier)
/** Ce que ce fichier dit de ce serveur, au caractère près : aucune référence `{file:…}` ou `{env:…}` n'y est remplacée. */
function brut(fichier: string, nom: string): unknown {
  if (!/\.jsonc?$/.test(fichier) || !existsSync(fichier)) return undefined
  const lu: { mcpServers?: Record<string, unknown> } | undefined = parse(readFileSync(fichier, "utf8"))
  const ancien = path.basename(fichier) === "mcp.json" ? lu?.mcpServers?.[nom] : undefined
  if (isRecord(ancien)) return McpMigrator.convertServer(nom, ancien)
  const { value } = ConfigV2Compat.lower(lu)
  return isRecord(value) && isRecord(value.mcp) ? value.mcp[nom] : undefined
}

/** Le fichier qui définit ce serveur, `modifiable` si c'est celui où la page écrit, et le seul de son dossier à en parler. */
function definition(nom: string, { effective, directory, sources, targets }: Lieu) {
  const duProjet = Object.entries(effective.serveurs_du_projet ?? {}).find(([un]) => un === nom)?.[1]
  const anciens = [".kilocode", ".kilo"].map((dossier) => path.join(directory, dossier, "mcp.json"))
  const lus = [...anciens, ...sources.flatMap((un) => (un.exists && un.path ? [un.path] : []))]
  const siens = lus.filter((un) => (origine(un) === "projet") === !!duProjet).concat(duProjet?.source ?? [])
  const morceaux = [...new Set(siens.map(reel))].flatMap((fichier) => {
    const ecrit = brut(fichier, nom)
    return isRecord(ecrit) && Object.keys(ecrit).some((cle) => cle !== "enabled") ? [{ fichier, ecrit }] : []
  })
  const { fichier, ecrit } = morceaux.findLast((un) => definit(un.ecrit)) ?? {}
  const { path: cible, writable, raw } = targets[duProjet ? "project" : "global"]
  const seul = morceaux.filter((un) => path.dirname(un.fichier) === path.dirname(cible)).length === 1
  const modifiable = fichier === cible && writable && seul && isRecord(raw.mcp) && definit(raw.mcp[nom])
  return { duProjet: !!duProjet, fichier, ecrit, modifiable }
}

/** Les serveurs MCP des Réglages : à qui, ce que leur fichier en dit, et, s'ils ne sont pas `editable` ici, où (`reason`). */
export function serveursAffiches<Un extends Affiche>(liste: readonly Un[], lieu: Lieu): Un[] {
  return liste.map((un) => {
    const { duProjet, fichier, ecrit, modifiable } = definition(un.key, lieu)
    if (!duProjet && (!definit(un.value) || (un.source === "project" && !concerneIci()))) return un
    const montre = { ...un, editable: modifiable, reason: modifiable ? undefined : fichier }
    if (duProjet) return { ...montre, local: ecrit, source: "project", inherited: false, overridden: true }
    const global = un.global !== undefined
    return { ...montre, global: ecrit, source: global ? "global" : "system", inherited: global, overridden: false }
  })
}

/** Pourquoi rien n'est écrit : hors du fichier qui définit un serveur, seul son `enabled` l'est, `mcp.servers` compris. */
export function refusDeServeur(scope: "global" | "project", { mcp = {} }: Info, lieu: Lieu) {
  for (const [nom, un] of [...Object.entries(mcp), ...Object.entries(isRecord(mcp.servers) ? mcp.servers : {})]) {
    if (!isRecord(un) || Object.keys(un).every((cle) => cle === "enabled")) continue
    const { duProjet, fichier, modifiable } = definition(nom, lieu)
    if (modifiable && duProjet === (scope === "project") && un === mcp[nom]) continue
    if (!duProjet && !fichier && !definit(lieu.effective.mcp?.[nom])) continue
    const ou = fichier ? `is defined in ${fichier}. Edit it there.` : "is set by your organization or administrator."
    return { message: `Not saved: this MCP server ${ou}`, path: lieu.targets[scope].path, shadowedBy: fichier }
  }
  return undefined
}
