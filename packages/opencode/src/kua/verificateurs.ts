// kua_change: module de Kua (M12b-3b, lot C) : la règle des vérificateurs de code que l'utilisateur a allumés.
//
// Un serveur de langage ou `tsc` exécute ce que range le projet (`node_modules`, `.venv`, greffons). Le réglage du bac en
// décide : allumé, ils tournent dans le bac des commandes, sans réseau. Allumé pour une seule conversation, aussi : ils sont
// communs à tout projet ouvert où elle peut écrire (`tenir`). Un bac qui ne se prépare pas : ils ne partent pas, et
// l'utilisateur l'apprend.
// Bac éteint, ou ailleurs que dans l'application sur Mac : rien ne change. Le reste est dans `verificateurs-postes.ts`.
import { Cause, Effect } from "effect"
import { run } from "@kilocode/sandbox"
import type { Info } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import { profilDesVerificateurs } from "@/kilocode/sandbox/policy"
import { LieuxCourants } from "./bac"
import { bacDuProcessus } from "./bac-arriere-plan"
import { enVigueur } from "./projet"
import { garder, LIBRE, type Garde, type Regle } from "./verificateurs-postes"

const refuser = (raison: string): Regle => ({ sorte: "refus", raison })

/** La garde du moment ; à demander avant chaque usage, car le bac a pu changer. */
export const gardeDuProjet = Effect.fn("KuaVerificateurs.gardeDuProjet")(function* (reglages: Info) {
  const projet = yield* InstanceState.context
  if (!enVigueur(reglages)) {
    const libre = yield* Effect.promise(() => garder(projet, LIBRE))
    if (libre) return libre
  }
  const lieux = yield* LieuxCourants
  const regle = yield* Effect.suspend(() => run(profilDesVerificateurs(projet, reglages, lieux), bacDuProcessus)).pipe(
    Effect.map((bac): Regle => (bac ? { sorte: "bac", bac } : refuser("no sandbox"))),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Effect.succeed(refuser(String(Cause.squash(cause)))),
    ),
  )
  return yield* Effect.promise(async (): Promise<Garde> => {
    const garde = await garder(projet, regle)
    if (!garde) throw new Error("only a free rule is refused")
    return garde
  })
})
