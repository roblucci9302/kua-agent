// kua_change: module de Kua (chantier 1.4) : npm coupé pour les fournisseurs et les extensions.
//
// Décision 13 du plan : dans Kua, le moteur n'installe depuis npm ni le SDK d'un fournisseur non
// embarqué (provider/provider.ts) ni une extension de l'agent (plugin/shared.ts) ni la dépendance
// des extensions locales (kilocode/config/plugin-deps.ts). npm reste permis pour les outils de
// code (formateurs, serveurs de langage) : Npm lui-même n'est pas touché.
// KUA_SANS_NPM=1 est posée par l'extension (kilo-vscode/src/kua/coupures.ts) ; le refus a lieu
// avant tout accès réseau, à l'endroit où l'échec de l'installation remontait chez Kilo.
import { Effect } from "effect"
import { npmCoupe, SANS_NPM } from "@opencode-ai/core/kua/client"
import type { Npm } from "@opencode-ai/core/npm"

export const VARIABLE = SANS_NPM

/** Ce que l'installation refusée devait apporter. */
export type Sorte = "fournisseur" | "extension"

type Env = Readonly<Record<string, string | undefined>>

export function message(sorte: Sorte, nom: string): string {
  const objet =
    sorte === "fournisseur" ? `le fournisseur ${nom} n'est pas embarqué.` : `l'extension ${nom} n'est pas embarquée.`
  return `Kua n'installe pas de paquets depuis npm : ${objet}`
}

/** Installation refusée ; son message est celui que voit l'utilisateur. */
export class RefusNpm extends Error {
  readonly sorte: Sorte

  constructor(sorte: Sorte, nom: string) {
    super(message(sorte, nom))
    this.name = "KuaRefusNpm"
    this.sorte = sorte
  }
}

export function coupe(env: Env = process.env): boolean {
  return npmCoupe(env)
}

/** À appeler juste avant `Npm.add` : lève RefusNpm si npm est coupé. */
export function verifier(sorte: Sorte, nom: string, env: Env = process.env): void {
  if (coupe(env)) throw new RefusNpm(sorte, nom)
}

/**
 * L'installation, ou un échec RefusNpm si npm est coupé (lu au moment de l'exécution) ; dans ce
 * cas `effet` n'est même pas appelé.
 */
export function garder<A, E, R>(
  sorte: Sorte,
  nom: string,
  effet: () => Effect.Effect<A, E, R>,
  env: Env = process.env,
): Effect.Effect<A, E | RefusNpm, R> {
  return Effect.suspend((): Effect.Effect<A, E | RefusNpm, R> =>
    coupe(env) ? Effect.fail(new RefusNpm(sorte, nom)) : effet(),
  )
}

type Installer = Npm.Interface["install"]

/**
 * `npm.install` gardé : échec RefusNpm, sans rien lancer, si npm est coupé. Le nom montré est
 * celui des paquets demandés (ex. « @kilocode/plugin »), à défaut le dossier.
 */
export function installation(npm: Pick<Npm.Interface, "install">, sorte: Sorte, env: Env = process.env) {
  return {
    install: (...args: Parameters<Installer>) => {
      const [dossier, demande] = args
      const nom = demande?.add.map((paquet) => paquet.name).join(", ") || dossier
      return garder(sorte, nom, () => npm.install(...args), env)
    },
  }
}

export * as KuaSansNpm from "./sans-npm"
