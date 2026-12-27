// kua_change: décor des essais « kua sans carte » (M12c-c) : l'agent que donne le vrai `Agent.Service`, calculé d'après de
// vrais fichiers de réglages. Un agent de décor ne porterait jamais ce que le moteur pose sur ses propres règles.
import { readdirSync, rmSync } from "node:fs"
import path from "node:path"
import { Effect, Layer } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Database } from "@opencode-ai/core/database/database"
import { Global } from "@opencode-ai/core/global"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { Agent } from "@/agent/agent"
import { BackgroundJob } from "@/background/job"
import { Bus } from "@/bus"
import { Config } from "@/config/config"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { EventV2Bridge } from "@/event-v2-bridge"
import { SessionDrain } from "@/kilocode/session/drain"
import type { Permission } from "@/permission"
import { Provider } from "@/provider/provider"
import type { MessageV2 } from "@/session/message-v2"
import type { SessionPrompt } from "@/session/prompt"
import { SessionRunState } from "@/session/run-state"
import { MessageID, PartID, SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { ToolRegistry } from "@/tool/registry"
import { TaskTool, type TaskPromptOps } from "@/tool/task"
import { Truncate } from "@/tool/truncate"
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

// --- Déléguer --------------------------------------------------------------------------------------------------------

const MODELE = { providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test-model") }

const deleguant = Layer.mergeAll(
  testInstanceStoreLayer,
  AppNodeBuilder.build(
    LayerNode.group([
      Agent.node,
      BackgroundJob.node,
      Bus.node,
      Config.node,
      CrossSpawnSpawner.node,
      Database.node,
      EventV2Bridge.node,
      Provider.node,
      RuntimeFlags.node,
      Session.node,
      SessionDrain.node,
      SessionProjector.node,
      SessionRunState.node,
      SessionStatus.node,
      ToolRegistry.node,
      Truncate.node,
    ]),
  ),
)

const reponseDe = (sessionID: SessionID, agent: string, parentID: MessageID): MessageV2.Assistant => ({
  id: MessageID.ascending(),
  role: "assistant",
  parentID,
  sessionID,
  mode: agent,
  agent,
  cost: 0,
  path: { cwd: "/tmp", root: "/tmp" },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  ...MODELE,
  time: { created: Date.now() },
})

/** Le sous-agent ne fait rien : seule compte la conversation que l'outil lui a ouverte. */
const muet: TaskPromptOps = {
  cancel: () => Effect.void,
  resolvePromptParts: (texte) => Effect.succeed([{ type: "text" as const, text: texte }]),
  prompt: (appel: SessionPrompt.PromptInput) =>
    Effect.sync(() => {
      const info = { ...reponseDe(appel.sessionID, appel.agent ?? "", MessageID.ascending()), finish: "stop" }
      const part = { id: PartID.ascending(), messageID: info.id, sessionID: appel.sessionID, type: "text" as const, text: "fait" }
      return { info, parts: [part] } satisfies MessageV2.WithParts
    }),
}

/**
 * Chaque agent de `chaine` délègue au suivant par le vrai outil `task`. Rend la conversation du dernier, relue de la base :
 * ce qui ne vit que dans la mémoire du moteur n'y est plus.
 */
export function deleguer({ projet }: Monde, chaine: readonly string[], permission?: Permission.Ruleset): Promise<Session.Info> {
  // Dans Kua, et dans lui seul, un sous-agent suit ce que son appelant doit demander.
  process.env.KILO_CLIENT = "vscode"
  return Effect.runPromise(
    provideInstance(projet)(
      Effect.gen(function* () {
        yield* seedProject
        const sessions = yield* Session.Service
        const outil = yield* (yield* TaskTool).init()
        let ici = yield* sessions.create({ title: "Depart", ...(permission ? { permission: [...permission] } : {}) })
        for (const [rang, vers] of chaine.slice(1).entries()) {
          const de = chaine[rang]!
          const demande = yield* sessions.updateMessage({
            id: MessageID.ascending(),
            role: "user",
            sessionID: ici.id,
            agent: de,
            model: MODELE,
            time: { created: Date.now() },
          })
          const message = yield* sessions.updateMessage(reponseDe(ici.id, de, demande.id))
          const { metadata } = yield* outil.execute(
            { description: "essai", prompt: "Fais.", subagent_type: vers },
            {
              sessionID: ici.id,
              messageID: message.id,
              agent: de,
              abort: new AbortController().signal,
              extra: { promptOps: muet },
              messages: [],
              metadata: () => Effect.void,
              ask: () => Effect.void,
            },
          )
          ici = yield* sessions.get(SessionID.make(metadata.sessionId))
        }
        return ici
      }),
    ).pipe(Effect.provide(deleguant), Effect.scoped),
  )
}
