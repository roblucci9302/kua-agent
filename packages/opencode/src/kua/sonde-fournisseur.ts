// kua_change: module de Kua (N6, « la connexion perdue ») : la sonde du retour de la connexion vise le fournisseur.
//
// Après une coupure, le moteur garde la demande et attend (session/network.ts, ask), puis sonde toutes les 3 s
// (watch) avant de relancer le tour. Dans Kua (KUA_SONDE_LOCALE=1), la sonde de Kilo regarde les interfaces de la
// machine (sonde-reseau.ts) : vraie dès qu'une interface est active, même quand le modèle reste injoignable, d'où une
// relance vouée à l'échec toutes les 3 s. Ici, quand l'adresse du point d'accès du fournisseur de la session est
// connue, la sonde est une connexion TCP vers son hôte (`joindre`, le dial de network.ts : ni fetch, ni TLS, ni
// HTTP), SANS repli sur la machine : la session attend que le modèle soit joignable. Sans adresse (fournisseurs sans
// baseURL ni URL de catalogue), repli sur la sonde d'aujourd'hui. Hors de Kua, la sonde de Kilo reste entière.
import { KuaSondeReseau } from "./sonde-reseau"

type Env = Readonly<Record<string, string | undefined>>

export interface Sonde {
  /** L'adresse du point d'accès du fournisseur de la session, si elle est connue. */
  adresse?: () => Promise<string | undefined>
  /** Connexion TCP vers l'hôte de cette adresse : vrai si elle s'ouvre. */
  joindre: (adresse: string) => Promise<boolean>
  /** La sonde sans adresse : celle de Kilo, ou les interfaces de la machine dans Kua. */
  repli: () => Promise<boolean>
}

/** Vrai si la connexion au modèle paraît revenue. */
export async function sonder(sonde: Sonde, env: Env = process.env): Promise<boolean> {
  if (!KuaSondeReseau.demandee(env)) return sonde.repli()
  const adresse = await sonde.adresse?.().catch(() => undefined)
  if (!adresse) return sonde.repli()
  return sonde.joindre(adresse)
}

export * as KuaSondeFournisseur from "./sonde-fournisseur"
