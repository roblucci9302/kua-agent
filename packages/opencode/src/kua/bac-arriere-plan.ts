// kua_change: module de Kua (M12a, « le bac à sable ») : un serveur lancé par l'agent tourne dans le même bac que ses
// commandes. Le moteur lance ces processus lui-même, sans passer par le lanceur que le bac hérité surveille : sans ce
// module, `background_process` serait refusé (Kilo) ou tournerait dehors. Qui choisit la place : `arriere-plan.ts`.
import { existsSync } from "node:fs"
import { Effect } from "effect"
import { confine, current, CurrentProxy, reseauFiltre, type Profile, type ProxyRuntime } from "@kilocode/sandbox"
import { pasPrepare } from "./bac-clic"

export interface Lancement {
  readonly shell: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly env: NodeJS.ProcessEnv
}

/** Le bac où lancer un processus depuis cet outil ; `undefined` si ce n'est pas un bac de Kua qui sait le tenir. */
export const bacDuProcessus = Effect.gen(function* () {
  const bac = yield* current
  // Le relais d'un réseau limité par l'utilisateur ne vit que le temps d'un outil : un serveur lui survivrait, sans filtre.
  // Le nôtre dure autant que le moteur (`relais-fond.ts`).
  return bac?.filesystem.kua && (bac.network.mode !== "proxy" || reseauFiltre(bac)) ? bac : undefined
})

/** La même commande, sous le bac. Un refus du bac fait échouer le lancement : jamais de repli dehors. */
export function confiner(bac: Profile, lancement: Lancement, relais?: ProxyRuntime): Promise<Lancement> {
  return Effect.runPromise(
    Effect.scoped(
      Effect.map(
        confine(bac, {
          command: lancement.shell,
          args: lancement.args,
          cwd: lancement.cwd,
          environment: lancement.env,
        }),
        (confine) => ({
          shell: confine.command,
          args: confine.args,
          cwd: lancement.cwd,
          env: { ...confine.environment },
        }),
      ),
    ).pipe(Effect.provideService(CurrentProxy, relais)),
  )
}

/** Où part un processus, pour ce lancement seulement. `variables` : personne n'a cliqué, il n'en reçoit pas d'autres (M12c-b1). */
export interface Place {
  readonly bac: Profile
  readonly variables?: Readonly<Record<string, string | undefined>>
  /** Par où sort un réseau filtré (M12c-2) ; sans lui, un bac filtré refuse de lancer quoi que ce soit. */
  readonly relais?: ProxyRuntime | undefined
}

/** Ce qu'on sait du bac d'un processus ; `inconnue` : il y est né, dans un moteur arrêté depuis. */
export type Protection = "fermee" | "ouverte" | "inconnue"
export const protectionDe = (place: Place | undefined): Protection | undefined =>
  place && (place.variables ? "fermee" : "ouverte")

/** Un processus né dans un bac ne repart ni dehors, ni dans son ancien bac, qu'un clic avait pu ouvrir. */
export const REFUS_DE_RELANCE =
  "Kua protects this process, so it cannot be started again from here. Ask the agent to start it again."

/** À quoi le moteur reconnaît son processus. */
const PROPRES = ["TERM", "KILO_BACKGROUND_PROCESS_ID", "KILO_BACKGROUND_PROCESS_TOKEN"]

/** Le lancement tel qu'il aura lieu. Fermé, il ne charge pas les réglages du shell. Un échec ici : rien n'est parti. */
export async function preparer(place: Place | undefined, nu: Lancement, commande: string): Promise<Lancement> {
  if (!place) return nu
  if (!existsSync(nu.cwd))
    throw new Error(`This command was not run: the folder "${nu.cwd}" it runs in no longer exists. Tell the user.`)
  const env = { ...place.variables, ...Object.fromEntries(PROPRES.map((nom) => [nom, nu.env[nom]])) }
  const lancement = place.variables ? { ...nu, args: ["-c", commande], env } : nu
  return confiner(place.bac, lancement, place.relais).catch((cause: unknown) => {
    throw pasPrepare(cause)
  })
}
