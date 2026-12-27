import { homedir } from "node:os"
import type { Config, KiloClient } from "@kilocode/sdk/v2/client"
import { configFeatures, serverFeatures } from "../features"
import { retry } from "../services/cli-backend/retry"
import { m0dLire } from "../kua/m0d" // kua_change: provisoire
import type { ConfigTarget } from "./config-bindings"

type Client = Pick<KiloClient, "config" | "global" | "experimental">
type Settings = {
  maxCost: number
  languageCommitMessage: string
  claudeMigration: boolean
  "agentManager.autoBranchNaming": boolean
  "agentManager.branchPrefix": string
  "agentManager.worktreePool": boolean
}
let rang = 0
export async function fetchSnapshot(client: Client, dir: string, settings: () => Settings) {
  const n = ++rang
  const [{ data: config }, { data: global }, { data: overlay }, capabilities] = await Promise.all([
    retry(() => m0dLire(`réglages#${n} config`, () => client.config.get({ directory: dir }, { throwOnError: true }), (r) => `modele=${r.data?.model}`)),
    m0dLire(`réglages#${n} global`, () => client.global.config.get({ throwOnError: true })),
    m0dLire(`réglages#${n} overlay`, () => client.config.overlay({ directory: dir, scope: "project" }, { throwOnError: true })),
    m0dLire(`réglages#${n} capacités`, () => retry(() => serverFeatures(client, dir))),
  ])
  return {
    config,
    globalConfig: global,
    targets: overlay?.targets as { global: ConfigTarget; project: ConfigTarget } | undefined,
    // The overlay response carries the merged global scope as `global`; the config
    // snapshot names the same data `mergedGlobal`.
    mergedGlobal: (overlay?.global ?? global) as Config | undefined,
    workspaceConfig: overlay?.project,
    // The rules run in the `kilo serve` this extension host spawns, so its home directory
    // is the one a config entry's `~` or `$HOME` prefix expands to. The webview compares
    // saved entries against that directory and cannot read it itself.
    homeDir: homedir(),
    collections: overlay?.collections,
    settings: settings(),
    features: configFeatures(config, capabilities),
  }
}
