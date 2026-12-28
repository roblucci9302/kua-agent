// kua_change: module de Kua (M12c-b1) : un programme en arrière-plan suit la règle de `bash`. Chaque lancement et chaque
// relance se juge seul : fermé sans un clic pour lui, dans le bac que donnent les réglages d'aujourd'hui.
// Le lancement lui-même : `bac-arriere-plan.ts`. Limites connues : KUA.md, « M12c ».
import { Effect, Option } from "effect"
import { current, CurrentProxyFactory, currentProxy, run } from "@kilocode/sandbox"
import { Config } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import { BackgroundProcess } from "@/kilocode/background-process"
import * as SandboxPolicy from "@/kilocode/sandbox/policy"
import type * as Tool from "@/tool/tool"
import { AIDE_SURVIVANT, aideReseauDeFond } from "./adresses"
import { LieuxCourants } from "./bac"
import { bacDuProcessus, REFUS_DE_RELANCE, type Place } from "./bac-arriere-plan"
import { aButeSurLaFermeture, accordsDe, AIDE_DE_FOND, pasPrepare, selonLeClic } from "./bac-clic"
import { concerne } from "./bac-defaut"
import { fichiersDemandes, questionDesFichiers } from "./bac-sortie"
import { ordinaires } from "./projet-mcp"
import { partager, refuseesEnFond } from "./relais-fond"

type Contexte = Pick<Tool.Context, "ask" | "extra">

interface Programme {
  readonly commande: string
  readonly dossier: string
}

/** Lance ou relance, à la place que mérite cet appel : `partir` la reçoit ; `undefined`, hors de tout bac de Kua. */
export function lancer<A>(ctx: Contexte, programme: Programme, partir: (place: Place | undefined) => Promise<A>) {
  const depart = selonLeClic({ accords: accordsDe(ctx.extra), ...programme }, (ferme) =>
    Effect.gen(function* () {
      const bac = yield* bacDuProcessus
      if (ferme && !bac) return yield* Effect.die(pasPrepare("no sandbox holds this process"))
      const relais = yield* currentProxy
      return yield* Effect.promise(() => partir(bac && { bac, relais, ...(ferme ? { variables: ordinaires() } : {}) }))
    }),
  )
  // Le relais du bac fermé doit survivre à cet outil : tous les programmes partagent le même (M12c-2).
  return Effect.gen(function* () {
    return yield* depart.pipe(Effect.provideService(CurrentProxyFactory, partager(yield* CurrentProxyFactory)))
  })
}

/** Pose la question de `personal_files`, si cet appel le demande ; vrai si elle a tenu lieu de celle de la commande. */
export const demanderLesFichiers = Effect.fn("KuaArrierePlan.demanderLesFichiers")(function* (
  ctx: Contexte,
  parametres: unknown,
  programme: Programme & { readonly persistant: boolean },
) {
  const fichiers = yield* fichiersDemandes(parametres)
  if (!fichiers || accordsDe(ctx.extra).clic) return false
  const { directory: projet } = yield* InstanceState.context
  yield* ctx.ask(questionDesFichiers(fichiers, { ...programme, motifs: [], projet }))
  return true
})

/**
 * Né dans un bac, un programme n'en sort plus : si l'utilisateur a éteint la protection depuis, sa relance se fait dans
 * celui que donneraient ses réglages d'aujourd'hui, protection allumée.
 */
export function dansUnBac<A, E, R>(ne: boolean, effet: Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    if (!ne || (yield* current)) return yield* effet
    // Absent là où l'outil tourne sans moteur : rien ne part alors.
    const config = Option.getOrUndefined(yield* Effect.serviceOption(Config.Service))
    if (!config) return yield* Effect.die(pasPrepare("the settings cannot be read"))
    const reglages = yield* config.get()
    const bac = SandboxPolicy.profilDeReprise(yield* InstanceState.context, reglages, yield* LieuxCourants)
    if (!bac.filesystem.kua || bac.network.mode === "proxy")
      return yield* Effect.die(pasPrepare("no sandbox can hold this process with these settings"))
    return yield* run(bac, Effect.orDie(effet)).pipe(Effect.mapError(pasPrepare))
  })
}

const EN_VIE: readonly BackgroundProcess.Info["status"][] = ["starting", "running", "ready"]

/** Ce que rend l'outil, avec comment demander si ce programme, mort ou vivant, a buté sur la fermeture ou sur le réseau. */
export const avecAideDeFond = Effect.fn("KuaArrierePlan.avecAideDeFond")(function* <T extends { readonly output: string }>(
  id: BackgroundProcess.ID,
  rendu: T,
) {
  const info = yield* Effect.promise(() => BackgroundProcess.get(id))
  const protection = yield* Effect.promise(() => BackgroundProcess.protection(id))
  if (!info || !protection || protection === "ouverte" || info.exitCode === 0) return rendu
  // En tête : d'une longue sortie, l'agent ne reçoit que le début.
  const aides = aButeSurLaFermeture(info.output) ? [AIDE_DE_FOND] : []
  // Un réseau coupé ou limité par l'utilisateur est son choix : ces phrases seraient fausses.
  const ouvert = ((yield* current)?.network.mode ?? "allow") === "allow"
  const reseau = ouvert ? aideReseauDeFond(info.output, yield* Effect.promise(refuseesEnFond)) : undefined
  if (ouvert && protection === "inconnue" && EN_VIE.includes(info.status)) aides.push(AIDE_SURVIVANT)
  if (reseau) aides.push(reseau)
  return aides.length > 0 ? { ...rendu, output: [...aides, rendu.output].join("\n\n") } : rendu
})

/** L'écran ne sait pas demander un clic pour un lancement : la raison de refuser sa relance, s'il y en a une. */
export const refusDeRelancer = Effect.fn("KuaArrierePlan.refusDeRelancer")(function* (id: BackgroundProcess.ID) {
  const info = yield* Effect.promise(() => BackgroundProcess.get(id))
  if (!info) return undefined
  if (yield* Effect.promise(() => BackgroundProcess.protection(id))) return REFUS_DE_RELANCE
  if (!concerne(yield* LieuxCourants)) return undefined
  return (yield* SandboxPolicy.status(info.sessionID)).enabled ? REFUS_DE_RELANCE : undefined
})
