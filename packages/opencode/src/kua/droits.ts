// kua_change: module de Kua (M12b-2) : les droits d'un agent, tels que chaque lecteur du moteur doit les lire.
//
// `agent.permission` mêle les règles de l'utilisateur et celles du projet : elle ne permet rien. Elle sert à être montrée,
// et à ajouter des refus aux sous-agents (`KiloTask.inherited`). Tout ce qui décide passe par ici. Les deux listes ne se
// mettent jamais à la suite l'une de l'autre : la dernière règle gagne, un `allow` du projet effacerait un refus. Un essai
// lit les sources et refuse un nouveau lecteur direct (`projet-lecteurs.test.ts`).
import { fermesALAnnexe } from "@/kua/annexe"
import { Permission } from "@/permission"

export interface Droits {
  /** Les règles de l'agent, calculées sans le projet. */
  readonly regles: Permission.Ruleset
  /**
   * Des listes qui ne peuvent que demander ou refuser en plus, chacune lue seule : celle du projet, puis, pour un agent du
   * projet que l'utilisateur a seulement réglé, celle qu'il a écrite pour « code » (`marquer`).
   */
  readonly projet: readonly Permission.Ruleset[]
}

/** Sans `droits`, le projet n'a rien écrit : les règles de l'agent sont celles de l'utilisateur. */
export interface Porteur {
  readonly permission: Permission.Ruleset
  readonly droits?: Droits
}

export const droits = (agent: Porteur): Droits => agent.droits ?? { regles: agent.permission, projet: [] }

/** L'agent, réduit à ce que l'utilisateur lui accorde : pour les gardes de Kilo, qui ne lisent qu'une liste. */
export const sansProjet = <A extends Porteur>(agent: A) => ({ ...agent, permission: [...droits(agent).regles] })

/** Pour le service des permissions : les règles de l'utilisateur, et celles du projet à part. */
export function pourDemander(agent: Porteur) {
  const { regles, projet } = droits(agent)
  return { ruleset: regles, projet }
}

/** L'agent, avec des listes de plus, qui ne peuvent que demander ou refuser. La première place reste celle du projet. */
export function avecListes<A extends Porteur>(agent: A, listes: readonly Permission.Ruleset[]): A {
  if (!listes.length) return agent
  const { regles, projet } = droits(agent)
  const [duProjet = [], ...autres] = projet
  return { ...agent, droits: { regles, projet: [duProjet, ...autres, ...listes] } }
}

/** Les outils à cacher au modèle : ceux que l'utilisateur ferme, ceux que le projet ferme, et ceux d'une annexe. */
export function caches(outils: string[], agent: Porteur, session: Permission.Ruleset = []) {
  const { regles, projet } = droits(agent)
  return new Set([
    ...Permission.disabled(outils, Permission.merge(regles, session)),
    ...projet.flatMap((liste) => [...Permission.disabled(outils, liste)]),
    ...fermesALAnnexe(outils, session),
  ])
}

export function visibles<T>(outils: Record<string, T>, agent: Porteur, session?: Permission.Ruleset): Record<string, T> {
  const fermes = caches(Object.keys(outils), agent, session)
  return Object.fromEntries(Object.entries(outils).filter(([nom]) => !fermes.has(nom)))
}

/** L'un ou l'autre refuse-t-il ? */
export const refuse = (permission: string, motif: string, agent: Porteur) =>
  Permission.decider(permission, motif, pourDemander(agent)).action === "deny"
