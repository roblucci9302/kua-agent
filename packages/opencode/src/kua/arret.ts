// kua_change: module de Kua (M6b, « se déconnecter ») : arrête le travail en cours, dans tous les projets ouverts, sans
// fermer les projets. Appelé par `DELETE /kua/jeton` (jeton-route.ts), une fois le jeton oublié : rien ne repart ensuite.
import { Effect } from "effect"
import { InstanceRef } from "@/effect/instance-ref"
import { InstanceStore } from "@/project/instance-store"
import { SessionPrompt } from "@/session/prompt"
import { SessionStatus } from "@/session/status"

/** Un échec n'empêche pas d'arrêter le reste. */
const sansEchec = <R>(quoi: string, effet: Effect.Effect<void, never, R>) =>
  effet.pipe(Effect.catchCause((cause) => Effect.logWarning(`kua : ${quoi} n'a pas pu être arrêté`, { cause })))

const arreterProjet = Effect.gen(function* () {
  const statuts = yield* SessionStatus.Service
  const sessions = yield* SessionPrompt.Service
  // "tree" : ses sous-agents avec elle.
  for (const session of (yield* statuts.list()).keys())
    yield* sansEchec("le travail d'une session", sessions.cancel(session, "tree"))
})

/** Chaque projet a ses propres sessions : elles ne se lisent et ne s'arrêtent que depuis lui (`InstanceRef`). */
export const arreterSessions = Effect.gen(function* () {
  const projets = yield* InstanceStore.Service
  for (const projet of yield* projets.list())
    yield* sansEchec("le travail d'un projet", arreterProjet.pipe(Effect.provideService(InstanceRef, projet)))
})
