// kua_change: module propre à Kua (M12b-2). Les Réglages modifient les autorisations de l'utilisateur : ils partent donc
// des siennes. Kilo y montrait la configuration mêlée ; ce qu'un projet avait écrit s'enregistrait alors chez lui, et ce
// que le projet cachait s'effaçait. Le moteur envoie les siennes à part (`siens`) dès qu'un projet en écrit.
import type { AgentConfig, Config, ConfigCollections, McpConfig } from "../types/messages"
import { deepMerge, isRecord, stripNulls } from "../utils/config-utils"

/** Ce que l'hôte envoie. `siens` n'est pas un réglage : il reste hors de `Config`, dont l'import et l'export lisent les clés. */
export type Recue = Config & { siens?: Config }

/** La configuration que les Réglages montrent et modifient. `attente` : les modifications pas encore enregistrées. */
export function sienne(config: Recue, attente: Partial<Config>): Config {
  if (!config.siens) return config
  const { permission, agent, tools, skills } = stripNulls(deepMerge(config.siens, attente))
  return { ...config, permission, agent, tools, skills }
}

/**
 * Ce que l'utilisateur a écrit dans ses propres fichiers, en entier, avec ses modifications en attente. Pour les réglages
 * hors de `siens` : une liste ou une variante du projet ne part pas d'ici vers chez lui.
 */
export function personnelle(globale: Config, attente: Partial<Config>): Config {
  return stripNulls(deepMerge(globale, attente))
}

/** La variante des sous-agents dans cette configuration : celle de leur modèle, sinon la générale. */
export function varianteSousAgents({ subagent_model, subagent_variant, subagent_variant_overrides }: Config) {
  if (!subagent_model) return undefined
  return subagent_variant_overrides?.[subagent_model] ?? subagent_variant ?? undefined
}

/** Comme dans le moteur (`opencode/src/kua/autorisations.ts`) : les agents de Kua qu'un projet ne cache pas. */
const FERMES = new Set(["ask", "plan", "orchestrator"])

/**
 * Un agent, tel que sa page le montre : ses consignes, son modèle et le reste comme il s'applique, projet compris, avec les
 * seules autorisations de l'utilisateur. « Masqué » et « désactivé » : ceux du projet se taisent quand le moteur les écarte.
 * `construit` : le moteur a cet agent dans sa liste. Ce que la page enregistre part de `siennes`, jamais d'ici.
 */
export function agentMontre(melee: Config, siennes: Config, nom: string, construit: boolean): AgentConfig {
  const agent = melee.agent?.[nom] ?? {}
  if (melee === siennes) return agent
  const sien = siennes.agent?.[nom]
  // « build » est l'ancien nom de « code » : le moteur y lit aussi ce que l'utilisateur a réglé.
  const regle = sien ?? (nom === "code" ? siennes.agent?.build : undefined)
  const { permission: _permission, hidden, disable, ...reste } = agent
  return {
    ...reste,
    permission: sien?.permission,
    hidden: regle || FERMES.has(nom) ? regle?.hidden : hidden,
    disable: regle || (FERMES.has(nom) && construit) ? regle?.disable : disable,
  }
}

/**
 * Un serveur MCP du projet, tel que sa page le montre et l'enregistre : le fichier du projet que l'écran modifie, complété par
 * ce que le moteur dit de ses autres fichiers (`local`). Jamais la configuration mêlée : ce que l'utilisateur a réglé n'entre
 * pas dans le projet, et le serveur ne part pas chez lui.
 */
export function serveurDuProjet(nom: string, projet: Config, collections: ConfigCollections): McpConfig {
  const ecrit = projet.mcp?.[nom]
  if (ecrit?.type) return ecrit
  const local = collections.mcp?.find((une) => une.key === nom)?.local
  return { ...(isRecord(local) ? local : {}), ...ecrit }
}

/**
 * Une variable de moins. `null` l'efface du fichier : absente, elle y resterait, car un enregistrement s'ajoute à ce qui est
 * écrit. `env` est l'autre nom d'`environment`.
 */
export function sansVariable({ environment, env }: McpConfig, nom: string): Partial<McpConfig> {
  return { ...(env ? { env: { ...env, [nom]: null } } : {}), environment: { ...(environment ?? env), [nom]: null } }
}

/** L'utilisateur a-t-il allumé ou éteint lui-même ce serveur du projet ? Son choix l'emporte : c'est lui qui change. */
export function allumeChezLui(nom: string, globale: Config): boolean {
  const sien = globale.mcp?.[nom]
  return sien?.enabled !== undefined && sien.type === undefined
}
