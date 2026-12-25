// kua_change: module de Kua (M12a, « le bac à sable ») : le bac est allumé par défaut sur Mac, dans l'application.
//
// Appelé par `SandboxConfig.resolve`. Un choix écrit de l'utilisateur est respecté tel quel ; sans choix, le bac est
// allumé et le réseau reste ouvert (`npm install` en a besoin ; ce qui ne se lit pas ne peut pas partir). La page de
// réglages dit la même chose : `packages/kilo-vscode/src/shared/bac.ts`, comparée à ce module par un essai.
import { backendSupport } from "@kilocode/sandbox"
import { Flag } from "@opencode-ai/core/flag/flag"
import { CLIENT_DE_KUA } from "@opencode-ai/core/kua/client"

export interface Contexte {
  readonly plateforme: NodeJS.Platform
  readonly client: string
  /** Le système sait-il tenir le bac ? */
  readonly tenu: boolean
}

export function contexte(): Contexte {
  return { plateforme: process.platform, client: Flag.KILO_CLIENT, tenu: backendSupport().available }
}

/** Le bac de Kua s'applique-t-il ici ? */
export function concerne(ici: Pick<Contexte, "plateforme" | "client">) {
  return ici.plateforme === "darwin" && ici.client === CLIENT_DE_KUA
}

interface Reglage {
  readonly enabled?: boolean | undefined
  readonly network?: "allow" | "deny" | undefined
  readonly allowed_hosts?: readonly string[] | undefined
  readonly writable_paths?: readonly string[] | undefined
}

export function parDefaut(reglage: Reglage | undefined, ici: Contexte = contexte()): Reglage | undefined {
  if (reglage?.enabled !== undefined || !concerne(ici) || !ici.tenu) return reglage
  const reseauChoisi = reglage?.network !== undefined || (reglage?.allowed_hosts?.length ?? 0) > 0
  return { ...reglage, enabled: true, ...(reseauChoisi ? {} : { network: "allow" }) }
}
