// kua_change: module de Kua (M12b-3a) : les lignes « !`…` » d'une commande « / », lancées avant tout accord.
//
// Celles d'une commande du projet tournent dans le bac d'un programme du projet (`profilDuProjet` : dossier personnel fermé),
// avec les seules variables ordinaires. Le réglage du bac en décide, pas le bouton de la conversation. Un bac qui ne se
// prépare pas : la ligne ne part pas, et l'agent lit pourquoi ; jamais de repli dehors. Celles de l'utilisateur, et toutes si
// le bac est éteint ou ailleurs que dans l'application sur Mac, partent sans bac, sans les accès internes de Kua.
//
// Toutes partent du dossier de la conversation. Une ligne qui échoue rend son erreur et son code ; une ligne réussie mais
// muette rend son erreur s'il y en a une, sinon un vide.
import { Cause, Effect, Stream } from "effect"
import { current, run } from "@kilocode/sandbox"
import type { Info } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import { CommandTimeout } from "@/kilocode/command-timeout"
import { model as modelEnv } from "@/kilocode/process/env"
import { profilDuProjet } from "@/kilocode/sandbox/policy"
import { ChildProcessSpawner } from "effect/unstable/process"
import { LieuxCourants } from "./bac"
import { ordinaires } from "./projet-mcp"
import { enVigueur } from "./projet"
import { LIGNE } from "./projet-textes"

/** La fin d'une erreur dit la cause ; un programme bavard n'emplit pas la conversation. */
const ERREUR_MAX = 32 * 1024

interface Demande {
  readonly lignes: readonly string[]
  readonly shell: string
  readonly reglages: Info
  readonly duProjet: boolean
}

const raison = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

/** Joue une ligne. `enferme` : dans le bac déjà posé ; tout ce qu'elle a dit sur son erreur est alors rendu. */
const jouer = Effect.fnUntraced(function* (ligne: string, shell: string, cwd: string, enferme: boolean) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const env = enferme ? ordinaires() : modelEnv()
  const processus = yield* spawner.spawn(CommandTimeout.make(ligne, shell, { cwd, env, extendEnv: false }))
  let sortie = ""
  let erreur = ""
  const lire = Effect.all(
    [
      Stream.runForEach(Stream.decodeText(processus.stdout), (morceau) => Effect.sync(() => (sortie += morceau))),
      Stream.runForEach(Stream.decodeText(processus.stderr), (morceau) =>
        Effect.sync(() => (erreur = (erreur + morceau).slice(-ERREUR_MAX))),
      ),
    ],
    { concurrency: 2 },
  )
  const coupee = yield* CommandTimeout.drain(processus, lire, LIGNE.coupee)
  const code = coupee === undefined ? yield* processus.exitCode : 0
  const ratee = coupee !== undefined || code !== 0
  const dite = ratee || enferme || sortie.trim() === "" ? erreur.trim() : ""
  if (!ratee && dite === "") return sortie
  return [
    sortie.trimEnd(),
    dite,
    ...(code === 0 ? [] : [LIGNE.code(code)]),
    ...(coupee === undefined ? [] : [coupee]),
    ...(enferme ? [LIGNE.enfermee] : []),
  ]
    .filter((partie) => partie !== "")
    .join("\n\n")
}, Effect.scoped)

/** Ce que chaque ligne a répondu, dans l'ordre. */
export const lancer = Effect.fn("KuaLignes.lancer")(function* ({ lignes, shell, reglages, duProjet }: Demande) {
  const projet = yield* InstanceState.context
  const enferme = duProjet && enVigueur(reglages)
  const toutes = Effect.forEach(
    lignes,
    (ligne) =>
      jouer(ligne, shell, projet.directory, enferme).pipe(
        Effect.catch((cause) => Effect.succeed((enferme ? LIGNE.sansBac : LIGNE.echec)(raison(cause)))),
      ),
    { concurrency: "unbounded" },
  )
  if (!enferme) return yield* toutes
  const lieux = yield* LieuxCourants
  return yield* Effect.suspend(() =>
    run(
      profilDuProjet(projet, reglages, lieux),
      Effect.gen(function* () {
        // Sans un bac de Kua posé, une ligne partirait dehors.
        if (!(yield* current)?.filesystem.kua) return yield* Effect.fail(new Error("no sandbox"))
        return yield* toutes
      }),
    ),
  ).pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.succeed(lignes.map(() => LIGNE.sansBac(raison(Cause.squash(cause))))),
    ),
  )
})
