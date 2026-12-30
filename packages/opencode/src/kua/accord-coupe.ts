// kua_change: module de Kua. Une demande d'accord ne survit pas au travail qui l'a posée : quand il s'arrête, elle se ferme.
// Les outils s'arrêtent par un signal, que l'attente d'un accord doit donc écouter elle aussi.
import { Effect } from "effect"

/** Ce travail est arrêté : ni carte, ni accord, ni suite. */
export const siArrete = (signal?: AbortSignal) => Effect.suspend(() => (signal?.aborted ? Effect.interrupt : Effect.void))

const arret = (signal: AbortSignal) =>
  Effect.callback<never>((resume) => {
    const couper = () => resume(Effect.interrupt)
    if (signal.aborted) return couper()
    signal.addEventListener("abort", couper, { once: true })
    return Effect.sync(() => signal.removeEventListener("abort", couper))
  })

/**
 * Attend la réponse à une carte tant que le travail continue. S'il s'arrête, par le signal ou par l'interruption de celui
 * qui attend, `fermer` retire la carte et rien ne suit ; un accord donné au même instant que l'arrêt ne vaut plus.
 */
export const attendre = <A, E>(reponse: Effect.Effect<A, E>, fermer: Effect.Effect<void>, signal?: AbortSignal) =>
  (signal ? Effect.raceFirst(reponse, arret(signal)) : reponse).pipe(
    Effect.tap(() => siArrete(signal)),
    Effect.onInterrupt(() => fermer),
  )

export * as KuaAccord from "./accord-coupe"
