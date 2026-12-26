// kua_change: module de Kua (M12b-3b, lot C) : la règle des vérificateurs de code.
//
// Un serveur de langage ou `tsc` exécute ce que range le projet (`node_modules`, `.venv`, greffons), et ce qu'une commande de
// l'agent a pu y changer. Dans l'application sur Mac, ils tournent donc toujours dans le bac des commandes, sans réseau : ni le
// réglage du bac, ni le bouton d'une conversation n'y changent rien, et il n'y a rien à retenir de ce qui a été écrit avant.
// Un bac qui ne se prépare pas : ils ne partent pas, et l'utilisateur l'apprend.
// Ailleurs : rien ne change. Le reste est dans `verificateurs-postes.ts`.
import { Cause, Effect } from "effect"
import { run } from "@kilocode/sandbox"
import type { Info } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import { profilDesVerificateurs } from "@/kilocode/sandbox/policy"
import { LieuxCourants } from "./bac"
import { bacDuProcessus } from "./bac-arriere-plan"
import { concerne, contexte } from "./bac-defaut"
import { garder, LIBRE, type Regle } from "./verificateurs-postes"

const refuser = (raison: string): Regle => ({ sorte: "refus", raison })

/** La garde du moment ; à demander avant chaque usage, car le bac a pu changer. */
export const gardeDuProjet = Effect.fn("KuaVerificateurs.gardeDuProjet")(function* (reglages: Info) {
  const projet = yield* InstanceState.context
  if (!concerne(contexte())) return yield* Effect.promise(() => garder(projet, LIBRE))
  const lieux = yield* LieuxCourants
  const regle = yield* Effect.suspend(() => run(profilDesVerificateurs(projet, reglages, lieux), bacDuProcessus)).pipe(
    Effect.map((bac): Regle => (bac ? { sorte: "bac", bac } : refuser("no sandbox"))),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Effect.succeed(refuser(String(Cause.squash(cause)))),
    ),
  )
  return yield* Effect.promise(() => garder(projet, regle))
})
