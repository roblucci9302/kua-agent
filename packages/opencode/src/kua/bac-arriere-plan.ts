// kua_change: module de Kua (M12a, « le bac à sable ») : un serveur lancé par l'agent tourne dans le même bac que ses
// commandes. Le moteur lance ces processus lui-même, sans passer par le lanceur que le bac hérité surveille : sans ce
// module, `background_process` serait refusé (Kilo) ou tournerait dehors.
import type { ChildProcess } from "node:child_process"
import { Effect } from "effect"
import { confine, current, type Profile } from "@kilocode/sandbox"
import { tenir } from "./verificateurs-postes"

export interface Lancement {
  readonly shell: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly env: NodeJS.ProcessEnv
}

/** Le bac où lancer un processus depuis cet outil ; `undefined` si ce n'est pas un bac de Kua qui sait le tenir. */
export const bacDuProcessus = Effect.gen(function* () {
  const bac = yield* current
  // Le relais d'un réseau filtré ne vit que le temps d'un outil : un serveur lui survivrait, sans filtre.
  return bac?.filesystem.kua && bac.network.mode !== "proxy" ? bac : undefined
})

/** La même commande, sous le bac. Un refus du bac fait échouer le lancement : jamais de repli dehors. */
export function confiner(bac: Profile, lancement: Lancement): Promise<Lancement> {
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
    ),
  )
}

/** Les dossiers où ce bac laisse écrire. */
export const inscriptibles = (bac: Profile) => bac.filesystem.allowWrite.map((regle) => regle.path)

/**
 * Lance un processus qui écrira dans son bac après la fin de l'outil : il compte tant qu'il vit, et ne part qu'une fois arrêtés
 * les vérificateurs de dehors (M12b-3b). Hors du bac, rien ne change.
 */
export async function tenirPendant<P extends ChildProcess>(bac: Profile | undefined, lancer: () => Promise<P>): Promise<P> {
  if (!bac) return lancer()
  const { arretes, lacher } = tenir(inscriptibles(bac))
  try {
    await arretes
    const processus = await lancer()
    processus.once("exit", lacher)
    processus.once("error", lacher)
    return processus
  } catch (cause) {
    lacher()
    throw cause
  }
}

/** Un processus lancé dans le bac ne repart jamais dehors, même demandé par l'écran ou après un redémarrage. */
export function bacDeReprise(demande: Profile | undefined, connu: Profile | undefined, dansLeBac: boolean) {
  const bac = demande ?? connu
  if (dansLeBac && !bac) throw new Error("This process ran in the sandbox: ask the agent to start it again")
  return bac
}
