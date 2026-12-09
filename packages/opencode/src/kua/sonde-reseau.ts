// kua_change: module de Kua (chantier 1.4) : sonde réseau sans site extérieur.
//
// Après une coupure, Kilo sait si la connexion est revenue en joignant kilo.ai, example.com et
// cloudflare.com (session/network.ts, probe()). Dans Kua (KUA_SONDE_LOCALE=1, posée par
// kilo-vscode/src/kua/coupures.ts), la réponse vient des interfaces de la machine : vrai s'il en
// existe une non interne avec une adresse ni de boucle ni lien-local. Rien ne quitte la machine ;
// offlineGuard et watch() gardent le comportement de Kilo, seule la source du vrai/faux change.
import os from "node:os"

export const VARIABLE = "KUA_SONDE_LOCALE"

type Env = Readonly<Record<string, string | undefined>>
type Interfaces = Readonly<Record<string, readonly os.NetworkInterfaceInfo[] | undefined>>

/** Masque et préfixe de fe80::/10 (lien-local IPv6), sur le premier groupe de 16 bits. */
const MASQUE_LIEN_LOCAL_V6 = 0xffc0
const PREFIXE_LIEN_LOCAL_V6 = 0xfe80
const PREFIXE_LIEN_LOCAL_V4 = "169.254."

export function demandee(env: Env = process.env): boolean {
  return env[VARIABLE] === "1"
}

function lienLocal(adresse: string): boolean {
  if (!adresse.includes(":")) return adresse.startsWith(PREFIXE_LIEN_LOCAL_V4)
  const premier = Number.parseInt(adresse.split(":")[0] || "0", 16)
  return (premier & MASQUE_LIEN_LOCAL_V6) === PREFIXE_LIEN_LOCAL_V6
}

/** Vrai s'il existe au moins une interface réseau non interne avec une adresse routable. */
export function interfaceActive(interfaces: Interfaces = os.networkInterfaces()): boolean {
  return Object.values(interfaces).some((adresses) =>
    (adresses ?? []).some((info) => !info.internal && !lienLocal(info.address)),
  )
}

export * as KuaSondeReseau from "./sonde-reseau"
