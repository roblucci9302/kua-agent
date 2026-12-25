// kua_change: module propre à Kua (M12b-2). Les Réglages modifient les autorisations de l'utilisateur : ils partent donc
// des siennes. Kilo y montrait la configuration mêlée ; ce qu'un projet avait écrit s'enregistrait alors chez lui, et ce
// que le projet cachait s'effaçait. Le moteur envoie les siennes à part (`siens`) dès qu'un projet en écrit.
import type { AgentConfig, Config } from "../types/messages"
import { deepMerge, stripNulls } from "../utils/config-utils"

/** Ce que l'hôte envoie. `siens` n'est pas un réglage : il reste hors de `Config`, dont l'import et l'export lisent les clés. */
export type Recue = Config & { siens?: Config }

/** La configuration que les Réglages montrent et modifient. `attente` : les modifications pas encore enregistrées. */
export function sienne(config: Recue, attente: Partial<Config>): Config {
  if (!config.siens) return config
  const { permission, agent, tools, skills } = stripNulls(deepMerge(config.siens, attente))
  return { ...config, permission, agent, tools, skills }
}

/**
 * Un agent, tel que sa page le montre : ses consignes, son modèle et le reste comme il s'applique, projet compris, avec les
 * seules autorisations de l'utilisateur. Ce que la page enregistre part de `siennes`, jamais d'ici.
 */
export function agentMontre(melee: Config, siennes: Config, nom: string): AgentConfig {
  const agent = melee.agent?.[nom] ?? {}
  if (melee === siennes) return agent
  const { permission: _permission, ...reste } = agent
  const permission = siennes.agent?.[nom]?.permission
  return permission === undefined ? reste : { ...reste, permission }
}
