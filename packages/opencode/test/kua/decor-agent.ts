// kua_change: décor des essais « kua sans carte » (M12c-c) : l'agent que donne le vrai `Agent.Service`, calculé d'après de
// vrais fichiers de réglages. Un agent de décor ne porterait jamais ce que le moteur pose sur ses propres règles.
import { readdirSync, rmSync } from "node:fs"
import path from "node:path"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Database } from "@opencode-ai/core/database/database"
import { Global } from "@opencode-ai/core/global"
import { Agent } from "@/agent/agent"
import { Config } from "@/config/config"
import { provideInstance, seedProject, testInstanceStoreLayer } from "../fixture/fixture"
import type { Monde } from "./decor-bac"
import { poser } from "./decor-projet"

/** Le témoin de la reprise des anciens réglages : sans lui, Kilo peut écrire `bash: allow` de lui-même. */
export const TEMOIN_DE_REPRISE = ".bash-permission-migrated"

const VARIABLES = ["HOME", "KILO_CLIENT", "KILO_CONFIG_DIR", "KILO_CONFIG_CONTENT", "KILO_PERMISSION", "KILO_TEST_HOME"]
const anciennes = VARIABLES.map((nom) => [nom, process.env[nom]] as const)

/** Les réglages de l'utilisateur, à leur place, et lui seul : rien ne vient de la machine. */
export function reglerLUtilisateur({ maison }: Monde, siens: object) {
  for (const nom of ["KILO_CONFIG_DIR", "KILO_CONFIG_CONTENT", "KILO_PERMISSION"]) delete process.env[nom]
  process.env.KILO_TEST_HOME = maison
  poser(Global.Path.config, { "kilo.json": siens, [TEMOIN_DE_REPRISE]: "" })
}

/** Rend la machine comme elle était. */
export function rendreLaMachine() {
  for (const nom of readdirSync(Global.Path.config))
    rmSync(path.join(Global.Path.config, nom), { recursive: true, force: true })
  for (const [nom, valeur] of anciennes) {
    if (valeur === undefined) delete process.env[nom]
    else process.env[nom] = valeur
  }
}

const reel = Layer.mergeAll(
  testInstanceStoreLayer,
  AppNodeBuilder.build(LayerNode.group([Agent.node, Config.node, Database.node])),
)

/** L'agent, tel que le vrai service le calcule d'après les réglages de l'utilisateur et du projet. */
export function agentDuMoteur({ projet }: Monde, nom = "code"): Promise<Agent.Info> {
  return Effect.runPromise(
    provideInstance(projet)(seedProject.pipe(Effect.andThen(Agent.Service.use((agents) => agents.get(nom))))).pipe(
      Effect.flatMap((agent) => (agent ? Effect.succeed(agent) : Effect.die(new Error(`aucun agent ${nom}`)))),
      Effect.provide(reel),
      Effect.scoped,
    ),
  )
}
