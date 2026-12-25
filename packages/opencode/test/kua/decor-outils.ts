// kua_change: décor des essais du bac à sable (M12a) : tout ce dont les vrais outils de l'agent ont besoin pour tourner.
import { Layer } from "effect"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Database } from "@opencode-ai/core/database/database"
import * as AppProcess from "@opencode-ai/core/process"
import { Agent } from "@/agent/agent"
import { Bus } from "@/bus"
import { Config } from "@/config/config"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { EventV2Bridge } from "@/event-v2-bridge"
import { Format } from "@/format"
import { LSP } from "@/lsp/lsp"
import { Plugin } from "@/plugin"
import { Instruction } from "@/session/instruction"
import { Truncate } from "@/tool/truncate"
import { testInstanceStoreLayer } from "../fixture/fixture"

export const couche = Layer.mergeAll(
  AppNodeBuilder.build(CrossSpawnSpawner.node),
  AppNodeBuilder.build(AppProcess.node),
  AppNodeBuilder.build(Database.node),
  AppNodeBuilder.build(FSUtil.node),
  AppNodeBuilder.build(Plugin.node),
  AppNodeBuilder.build(Truncate.node),
  AppNodeBuilder.build(Agent.node),
  AppNodeBuilder.build(RuntimeFlags.node),
  AppNodeBuilder.build(Config.node),
  AppNodeBuilder.build(Format.node),
  AppNodeBuilder.build(LSP.node),
  AppNodeBuilder.build(Instruction.node),
  AppNodeBuilder.build(EventV2Bridge.node),
  Bus.layer,
  testInstanceStoreLayer,
)
export type Services = Layer.Success<typeof couche>
