// kua_change: module de Kua (M12a, « le bac à sable ») : ce que la page de réglages et le composeur disent du bac.
//
// Sur Mac, le moteur l'allume par défaut, réseau ouvert, tant que l'utilisateur n'a rien choisi
// (`packages/opencode/src/kua/bac-defaut.ts` ; un essai compare les deux). Le montrer éteint serait faux.

interface Reglage {
  enabled?: boolean
  network?: "allow" | "deny"
  allowed_hosts?: readonly string[]
}

/** Le réglage tel que le moteur l'applique ; inchangé dès que l'utilisateur a allumé ou éteint le bac lui-même. */
export function bacApplique(reglage: Reglage | undefined, parDefaut: boolean): Reglage | undefined {
  if (!parDefaut || reglage?.enabled !== undefined) return reglage
  const reseauChoisi = reglage?.network !== undefined || (reglage?.allowed_hosts?.length ?? 0) > 0
  return { ...reglage, enabled: true, ...(reseauChoisi ? {} : { network: "allow" as const }) }
}

/** La configuration, bac compris. */
export function avecBac<C extends { sandbox?: Reglage }>(configuration: C, parDefaut: boolean): C {
  const sandbox = bacApplique(configuration.sandbox, parDefaut)
  return sandbox === configuration.sandbox ? configuration : { ...configuration, sandbox }
}
