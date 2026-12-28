import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { httpClient } from "@opencode-ai/core/effect/app-node-platform"
import { serviceUse } from "@opencode-ai/core/effect/service-use"
import path from "path"
import { pathToFileURL } from "url"
import os from "os"
import { mergeDeep } from "remeda"
import { Global } from "@opencode-ai/core/global"
import fsNode from "fs/promises"
import { Flag } from "@opencode-ai/core/flag/flag"
import { notices } from "@opencode-ai/core/kilocode/fff" // kilocode_change
import { Auth } from "../auth"
import { Env } from "../env"
import { applyEdits, findNodeAtLocation, modify, parseTree } from "jsonc-parser" // kilocode_change - parseTree/findNodeAtLocation used in patchJsonc
import { InstallationLocal, InstallationVersion } from "@opencode-ai/core/installation/version"
import { existsSync } from "fs"
// kilocode_change start
import { GlobalBus } from "@/bus/global"
import { Event } from "../server/event"
// kilocode_change end
import { Account } from "@/account/account"
import { isRecord } from "@/util/record"
import type { ConsoleState } from "@opencode-ai/core/v1/config/console-state"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { InstanceState } from "@/effect/instance-state"
import { Context, Duration, Effect, Fiber, Layer, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/unstable/http"
import { EffectFlock } from "@opencode-ai/core/util/effect-flock"
import { containsPath, type InstanceContext } from "../project/instance-context"
import { ConfigV1 } from "@opencode-ai/core/v1/config/config"
import { RemoteAuthError } from "@opencode-ai/core/v1/config/error"
import { ConfigPermissionV1 } from "@opencode-ai/core/v1/config/permission"
import { ConfigPluginV1 } from "@opencode-ai/core/v1/config/plugin"
import { ConfigAgent } from "./agent"
import { ConfigCommand } from "./command"
import { ConfigManaged } from "./managed"
import { ConfigParse } from "./parse"
import { ConfigPaths } from "./paths"
import { ConfigPlugin } from "./plugin"
import { ConfigVariable } from "./variable"
import { ConfigV2Compat } from "./v2-compat"
import { Npm } from "@opencode-ai/core/npm"
import z from "zod" // kilocode_change - Kilo config compatibility schemas
// kilocode_change start
import { ZodOverride } from "@opencode-ai/core/effect-zod"
import { KilocodeConfig } from "../kilocode/config/config"
import { Excess } from "../kilocode/config/excess"
import { sanitizeProjectMcpHeaders } from "../kilocode/config/mcp-headers"
import { primaryPaths } from "../kilocode/primary-worktree"
import { Git } from "@/git"
import { KilocodeDefaultPlugins } from "@/kilocode/config/default-plugins"
import { KilocodeGlobalConfigStamp } from "@/kilocode/config/global-stamp"
import { SandboxConfig } from "@/kilocode/sandbox/config"
import { ExternalMarkdown } from "@/kilocode/config/external-markdown"
import { ClaudeMigration } from "@/kilocode/config/claude-migration" // kilocode_change
import { ProviderModels } from "@/kilocode/config/provider-models"
import { garderChoixGlobal } from "@/kua/choix-modele" // kua_change
import * as KuaProjet from "@/kua/projet" // kua_change: M12b-1
import { cumuler, type Autorisations } from "@/kua/autorisations-reglages" // kua_change: M12b-2
import { suivre } from "@/kua/commandes" // kua_change: M12b-3a
import { avisDe } from "@/kua/verificateurs-postes" // kua_change: M12b-3b
import { avisDesSecrets, dossierCharge } from "@/kua/secrets-projet" // kua_change
import * as KuaReglages from "@/kua/reglages-illisibles" // kua_change
import { aCompleter, ecrire, exigerSain, sain } from "@/kua/reglages-ecriture" // kua_change
import * as ReservedCommand from "@/kilocode/command/reserved" // kilocode_change
import type { KilocodeMarkdown } from "@/kilocode/config/markdown"
import {
  IndexingConfig as KiloIndexingConfig,
  IndexingSchema as KiloIndexingSchema,
} from "@kilocode/kilo-indexing/config"
import { unique } from "remeda"
import { installLocalPluginDependency, needsLocalPluginDependency } from "@/kilocode/config/plugin-deps"
// kilocode_change end
import { withTransientReadRetry } from "@/util/effect-http-client"
import * as Log from "@opencode-ai/core/util/log" // kilocode_change

const log = Log.create({ service: "config" }) // kilocode_change

// Custom merge function that concatenates array fields instead of replacing them
// Keep remeda's deep conditional merge type out of hot config-loading paths; TS profiling showed it dominates here.
function mergeConfig(target: Info, source: Info): Info {
  return mergeDeep(target, source) as Info
}

function mergeConfigConcatArrays(target: Info, source: Info, trusted = true): Info {
  // kilocode_change
  const merged = trusted ? mergeConfig(target, source) : KilocodeConfig.mergeProject(target, source)
  if (target.instructions && source.instructions) {
    merged.instructions = Array.from(new Set([...target.instructions, ...source.instructions]))
  }
  return merged
}

function normalizeLoadedConfig(data: unknown, source: string) {
  if (!isRecord(data)) return data
  const copy = KilocodeConfig.retireExperimentalFlags({ ...data }, source) // kilocode_change
  const hadLegacy = "theme" in copy || "keybinds" in copy || "tui" in copy
  if (!hadLegacy) return copy
  delete copy.theme
  delete copy.keybinds
  delete copy.tui
  log.warn("tui keys in the main config are deprecated; move them to tui.json", { path: source }) // kilocode_change
  return copy
}

// kilocode_change start
export const Warning = z.object({
  path: z.string(),
  message: z.string(),
  detail: z.string().optional(),
})
export type Warning = z.infer<typeof Warning>

const { caught: caughtWarning } = KilocodeConfig
// kilocode_change end

async function substituteWellKnownRemoteConfig(input: {
  value: unknown
  dir: string
  source: string
  env: Record<string, string>
}) {
  if (!isRecord(input.value) || typeof input.value.url !== "string") return undefined

  const url = await ConfigVariable.substitute({
    text: input.value.url,
    type: "virtual",
    dir: input.dir,
    source: input.source,
    env: input.env,
    trusted: true, // kilocode_change - well-known org config is a trusted source
  })
  const headers = isRecord(input.value.headers)
    ? Object.fromEntries(
        await Promise.all(
          Object.entries(input.value.headers)
            .filter((entry): entry is [string, string] => typeof entry[1] === "string")
            .map(async ([key, value]) => [
              key,
              await ConfigVariable.substitute({
                text: value,
                type: "virtual",
                dir: input.dir,
                source: input.source,
                env: input.env,
                trusted: true, // kilocode_change - well-known org config is a trusted source
              }),
            ]),
        ),
      )
    : undefined

  return { url, headers }
}

async function resolveLoadedPlugins<T extends { plugin?: ConfigPluginV1.Spec[] }>(config: T, filepath: string) {
  if (!config.plugin) return config
  for (let i = 0; i < config.plugin.length; i++) {
    // Normalize path-like plugin specs while we still know which config file declared them.
    // This prevents `./plugin.ts` from being reinterpreted relative to some later merge location.
    config.plugin[i] = await ConfigPlugin.resolvePluginSpec(config.plugin[i], filepath)
  }
  return config
}

export type Info = ConfigV1.Info & {
  // kilocode_change - keep exported so existing Config.Info call sites don't need repo-wide migration to ConfigV1.Info
  // plugin_origins is derived state, not a persisted config field. It keeps each winning plugin spec together
  // with the file and scope it came from so later runtime code can make location-sensitive decisions.
  plugin_origins?: ConfigPlugin.Origin[]
  // kilocode_change start - derived provenance for markdown paths selected by config
  instruction_origins?: Record<string, KilocodeMarkdown.Source>
  skill_path_origins?: Record<string, KilocodeMarkdown.Source>
  // derived provenance for permission patterns: which config scope (global XDG vs local project)
  // last set each permission + pattern. Keyed per pattern (not just per key) because global and
  // project config can contribute different patterns under the same key. Lets the runtime explain
  // why a tool call was auto-approved.
  permission_origins?: Record<string, Record<string, "global" | "local">>
  // kilocode_change end
  mcp_du_projet?: readonly string[] // kua_change: M12b-1, derived: the MCP servers that the project defines
  serveurs_du_projet?: KuaProjet.ServeursDuProjet // kua_change: M12b-2, derived: what the project wrote of them, sandbox on or off
  autorisations?: Autorisations // kua_change: M12b-2, derived: who wrote what of the permissions; absent when the project wrote nothing
  commandes_siennes?: Readonly<Record<string, string>> // kua_change: M12b-3a, derived: the command templates that the user wrote
  reglages_perdus?: readonly string[] // kua_change: derived: the user's damaged files with no correct version (kua/reglages-illisibles.ts)
}

// kilocode_change - value re-export for the call sites that pass Config.Info as a schema
export const Info = ConfigV1.Info

type State = {
  config: Info
  directories: string[]
  deps: Fiber.Fiber<void>[]
  warnings: Warning[] // kilocode_change
  empreinte: string // kua_change: celle des réglages globaux dont cet état vient
  consoleState: ConsoleState
}

export interface Interface {
  readonly get: () => Effect.Effect<Info>
  readonly getGlobal: () => Effect.Effect<Info>
  readonly getConsoleState: () => Effect.Effect<ConsoleState>
  readonly update: (config: Info) => Effect.Effect<void>
  // kilocode_change start
  readonly updateGlobal: (
    config: Info,
    options?: { dispose?: boolean },
  ) => Effect.Effect<{ info: Info; changed: boolean }>
  // kilocode_change end
  readonly invalidate: () => Effect.Effect<void>
  readonly directories: () => Effect.Effect<string[]>
  readonly waitForDependencies: () => Effect.Effect<void>
  readonly warnings: () => Effect.Effect<Warning[]> // kilocode_change
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Config") {}

export const use = serviceUse(Service)

function globalConfigFile() {
  // kilocode_change start
  const candidates = ["kilo.jsonc", "kilo.json", "opencode.jsonc", "opencode.json", "config.json"].map((file) =>
    // kilocode_change end
    path.join(Global.Path.config, file),
  )
  for (const file of candidates) {
    if (existsSync(file)) return file
  }
  return candidates[0]
}

function patchJsonc(input: string, patch: unknown, path: string[] = []): string {
  if (!isRecord(patch)) {
    // kilocode_change start - jsonc-parser throws when deleting a path whose
    // parent does not exist in the document; absent keys are already "unset"
    if (patch === null) {
      const tree = parseTree(input)
      if (!tree || !findNodeAtLocation(tree, path)) return input
    }
    // kilocode_change end
    const edits = modify(input, path, patch === null ? undefined : patch, {
      // kilocode_change
      formattingOptions: {
        insertSpaces: true,
        tabSize: 2,
      },
    })
    return applyEdits(input, edits)
  }

  // kilocode_change start — when the existing JSONC node at this path is a
  // scalar (e.g. permission.bash is "ask" as a string), jsonc-parser cannot
  // add child keys to it. Detect this case and replace the whole node with
  // the patch object in a single modify() call instead of recursing.
  // For permission keys, promote the scalar to { "*": scalarValue } so the
  // wildcard default is preserved, and carry only the patch entries that hold a
  // value. For other keys, replace directly.
  if (path.length > 0) {
    const tree = parseTree(input)
    const node = tree && findNodeAtLocation(tree, path)
    if (node && node.type !== "object") {
      const promoted = path[0] === "permission" && path.length === 2
      // The promoted object holds the wildcard default plus the valued entries of the patch.
      const kept = promoted
        ? Object.entries({ "*": node.value, ...patch }).filter(([, value]) => value !== null && value !== undefined)
        : []
      const replacement = promoted ? Object.fromEntries(kept) : patch
      // A promotion with nothing to carry removes the key instead of an empty object.
      const cleared = promoted && kept.length === 0
      const edits = modify(input, path, cleared ? undefined : replacement, {
        formattingOptions: { insertSpaces: true, tabSize: 2 },
      })
      return applyEdits(input, edits)
      // kilocode_change end
    }
  }
  // kilocode_change end

  return Object.entries(patch).reduce((result, [key, value]) => patchJsonc(result, value, [...path, key]), input)
}

function writable(info: Info) {
  // kilocode_change start - derived provenance is runtime-only and must never be persisted
  const {
    plugin_origins: _plugin_origins,
    instruction_origins: _instruction_origins,
    skill_path_origins: _skill_path_origins,
    permission_origins: _permission_origins,
    mcp_du_projet: _mcp_du_projet, // kua_change: M12b-1
    serveurs_du_projet: _serveurs_du_projet, // kua_change: M12b-2
    autorisations: _autorisations, // kua_change: M12b-2
    commandes_siennes: _commandes_siennes, // kua_change: M12b-3a
    reglages_perdus: _reglages_perdus, // kua_change
    ...next
  } = info
  // kilocode_change end
  return next
}

function writableGlobal(info: Info) {
  const next = writable(info)
  // When a user changes config from a value back to default in the Desktop app, we don't want to leave a blank `"shell": "",` key
  if ("shell" in next && next.shell === "") return { ...next, shell: undefined }
  return next
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const authSvc = yield* Auth.Service
    const accountSvc = yield* Account.Service
    const env = yield* Env.Service
    const npmSvc = yield* Npm.Service
    const http = yield* HttpClient.HttpClient
    const git = yield* Git.Service // kilocode_change
    const flock = yield* EffectFlock.Service // kilocode_change - serialize global config read-merge-write updates

    const readConfigFile = (filepath: string) => fs.readFileStringSafe(filepath).pipe(Effect.orDie)

    const decodeConfig = Effect.fnUntraced(function* (input: unknown, source: string) {
      const result = ConfigV2Compat.lower(normalizeLoadedConfig(input, source), source) // kilocode_change - Kilo normalizeLoadedConfig takes source
      yield* Effect.forEach(result.diagnostics, (diagnostic) =>
        Effect.logWarning("configuration compatibility diagnostic", {
          source,
          path: diagnostic.path,
          kind: diagnostic.kind,
          action: diagnostic.message,
        }),
      )
      return ConfigParse.schema(ConfigV1.Info, result.value, source)
    })

    const fetchRemoteJson = Effect.fnUntraced(function* <S extends Schema.Top>(
      url: string,
      headers: Record<string, string> | undefined,
      schema: S,
      loginOrigin: string,
    ) {
      const response = yield* HttpClient.filterStatusOk(withTransientReadRetry(http))
        .execute(
          HttpClientRequest.get(url).pipe(HttpClientRequest.acceptJson, HttpClientRequest.setHeaders(headers ?? {})),
        )
        .pipe(
          Effect.catch((error) => Effect.die(new Error(`failed to fetch remote config from ${url}: ${String(error)}`))),
        )
      const body = yield* response.text.pipe(
        Effect.catch((error) => Effect.die(new Error(`failed to read remote config from ${url}: ${String(error)}`))),
      )
      // An auth proxy can answer with an HTML login page at HTTP 200 (passes filterStatusOk); treat it as a re-auth error, not a decode failure.
      const contentType = (response.headers["content-type"] ?? "").toLowerCase()
      if (contentType.includes("html") || /^\s*<!doctype|^\s*<html/i.test(body)) {
        return yield* Effect.die(new RemoteAuthError({ url: loginOrigin, remote: url }))
      }
      return yield* Schema.decodeEffect(Schema.fromJsonString(schema))(body).pipe(
        Effect.catch((error) => Effect.die(new Error(`failed to decode remote config from ${url}: ${String(error)}`))),
      )
    })

    const loadConfig = Effect.fnUntraced(function* (
      text: string,
      options: { path: string } | { dir: string; source: string }, // kilocode_change // kua_change
      env?: Record<string, string>,
      // kilocode_change start - trusted allows {env:}; fileScope confines untrusted {file:} reads to a root
      trusted?: boolean,
      fileScope?: ConfigVariable.FileScope,
      configWarnings?: Warning[],
      // kilocode_change end
    ) {
      const source = "path" in options ? options.path : options.source
      // kua_change: start - a missing {file:} reference in the user's file leaves the rest of it in force
      const absentes = new Set<string | undefined>()
      const absente = trusted ? (cible?: string) => void absentes.add(cible) : undefined
      // kua_change: end
      const expanded = yield* Effect.promise(() =>
        ConfigVariable.substitute(
          "path" in options
            ? { text, type: "path", path: options.path, env, trusted, fileScope, absente } // kilocode_change // kua_change
            : { text, type: "virtual", ...options, env, trusted, fileScope }, // kilocode_change
        ),
      )
      configWarnings?.push(...[...absentes].map((cible) => KuaReglages.introuvable(source, cible))) // kua_change
      const parsed = ConfigParse.jsonc(expanded, source)
      const sanitized = ProviderModels.sanitize(parsed, source) // kilocode_change
      if (configWarnings) configWarnings.push(...sanitized.warnings) // kilocode_change
      const normalized = normalizeLoadedConfig(sanitized.config, source) // kilocode_change
      // kilocode_change start - preserve upstream excess-key compatibility while warning Kilo users about typos
      if (configWarnings) {
        // Warn for keys the V1 decoder drops and the V2 lowering does not consume. Probe the lowering
        // with only that key so the answer does not depend on the rest of the document, and treat a key
        // as consumed when the lowering adds a legacy counterpart for it.
        const consumed = (key: string, value: unknown) => {
          const lowered = ConfigV2Compat.lower({ [key]: value }, source).value
          return isRecord(lowered) && Object.keys(lowered).some((candidate) => candidate !== key)
        }
        const record = normalized as Record<string, unknown>
        const keys = Excess.keys(ConfigV1.Info, normalized).filter((key) => !consumed(key, record[key]))
        if (keys.length) {
          const detail = Excess.issue(keys)
          configWarnings.push({
            path: source,
            message: `Configuration is invalid at ${source}: ${detail}`,
            detail,
          })
        }
      }
      // kilocode_change end
      const data = yield* decodeConfig(normalized, source) // kilocode_change - upstream V2 compatibility lowering
      if (!("path" in options)) return data

      yield* Effect.promise(() => resolveLoadedPlugins(data, options.path))
      // kua_change: aucun `$schema` ajouté au fichier de l'utilisateur (c'était une adresse de Kilo)
      return data
    })

    const lireFichier = Effect.fnUntraced(function* ( // kua_change: appelé par `loadFile`, plus bas
      filepath: string,
      env?: Record<string, string>,
      trusted?: boolean, // kilocode_change
      fileScope?: ConfigVariable.FileScope, // kilocode_change
      configWarnings?: Warning[], // kilocode_change - collect MCP header expansion warnings
      texte?: string, // kua_change: déjà lu, ou la dernière version correcte de ce fichier
    ) {
      yield* Effect.logInfo("loading", { path: filepath })
      const text = texte ?? (yield* readConfigFile(filepath)) // kua_change
      if (!text) return {} as Info
      // kilocode_change start - remove variable-bearing project MCP headers before generic substitution can read them
      const sanitized =
        trusted === false ? sanitizeProjectMcpHeaders(ConfigParse.jsonc(text, filepath), filepath) : undefined
      const content = sanitized ? (JSON.stringify(sanitized.config) ?? text) : text
      if (sanitized && configWarnings) configWarnings.push(...sanitized.warnings)
      const data = yield* loadConfig(
        content,
        { path: filepath }, // kua_change
        trusted === false ? undefined : env,
        trusted,
        fileScope,
        configWarnings,
      )
      // kilocode_change end
      return data
    })

    // kua_change: start - un fichier de l'utilisateur abîmé laisse la place à sa dernière version correcte
    // `lus` : les textes vraiment lus, dont vient l'empreinte des réglages globaux ; un changement fait entre-temps se voit.
    const lecteur = (lus: Map<string, string | undefined>) => (
      filepath: string,
      env?: Record<string, string>,
      trusted?: boolean,
      fileScope?: ConfigVariable.FileScope,
      configWarnings?: Warning[],
    ) => {
      if (!trusted) return lireFichier(filepath, env, trusted, fileScope, configWarnings)
      const charger = (texte: string, avis: Warning[]) => lireFichier(filepath, env, trusted, fileScope, avis, texte)
      const texte = Effect.tap(readConfigFile(filepath), (lu) => Effect.sync(() => lus.set(filepath, lu)))
      return KuaReglages.lire(filepath, { texte, charger }, configWarnings)
    }
    const loadFile = lecteur(new Map())
    // kua_change: end

    let globalStamp = "" // kilocode_change
    // kua_change: start - relus parce que leur texte a changé, les réglages globaux s'annoncent, une fois par changement :
    // l'application redemande alors les avis. Vide : rien à comparer, ou l'enregistrement qui vient d'écrire s'annonce lui-même.
    let annoncee = ""
    const annoncer = Effect.sync(() => {
      const change = annoncee !== "" && annoncee !== globalStamp
      annoncee = globalStamp
      if (change)
        GlobalBus.emit("event", { directory: "global", payload: { type: Event.ConfigUpdated.type, properties: {} } })
    })
    // kua_change: end

    const loadGlobal = Effect.fnUntraced(function* (
      env?: Record<string, string>,
      configWarnings?: Warning[], // kilocode_change - retain excess-key diagnostics for cached trusted config
    ) {
      // kilocode_change start
      yield* Effect.promise(() => KilocodeConfig.migrateBashPermission())
      if (Flag.KILO_EXPERIMENTAL_CLAUDE_MIGRATION && !ClaudeMigration.unsupportedContext()) {
        yield* flock
          .withLock(
            Effect.promise(() => ClaudeMigration.run({ enabled: true })),
            `config:global:${path.resolve(Global.Path.config)}`,
          )
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("Claude Code configuration migration failed", { error: String(cause) }).pipe(
                Effect.as(undefined),
              ),
            ),
          )
      }
      globalStamp = yield* KilocodeGlobalConfigStamp.read(fs, Global.Path.config)
      // kilocode_change end
      // kua_change: start
      const lus = new Map<string, string | undefined>()
      const loadFile = lecteur(lus)
      // kua_change: end
      let result: Info = {}
      // Seed the default global config, but avoid writing when the user
      // explicitly routes config through env-provided paths or content.
      if (!Flag.KILO_CONFIG && !Flag.KILO_CONFIG_DIR && !Flag.KILO_CONFIG_CONTENT) {
        const file = globalConfigFile()
        if (KuaReglages.absent(file)) { // kua_change: un lien rompu n'est pas un fichier absent
          yield* fs
            .writeWithDirs(file, "{}") // kua_change: sans adresse de Kilo
            .pipe(Effect.catch(() => Effect.void))
        }
      }
      // kilocode_change - global config is user-owned and trusted to resolve {file:}/{env:} tokens
      result = mergeConfig(
        result,
        yield* loadFile(path.join(Global.Path.config, "config.json"), env, true, undefined, configWarnings),
      )
      // kilocode_change start
      result = mergeConfig(
        result,
        yield* loadFile(path.join(Global.Path.config, "kilo.json"), env, true, undefined, configWarnings),
      )
      result = mergeConfig(
        result,
        yield* loadFile(path.join(Global.Path.config, "kilo.jsonc"), env, true, undefined, configWarnings),
      )
      // kilocode_change end
      result = mergeConfig(
        result,
        yield* loadFile(path.join(Global.Path.config, "opencode.json"), env, true, undefined, configWarnings),
      ) // kilocode_change
      result = mergeConfig(
        result,
        yield* loadFile(path.join(Global.Path.config, "opencode.jsonc"), env, true, undefined, configWarnings),
      ) // kilocode_change

      const legacy = path.join(Global.Path.config, "config")
      if (existsSync(legacy)) {
        lus.set(legacy, yield* readConfigFile(legacy)) // kua_change
        yield* Effect.promise(() =>
          import(pathToFileURL(legacy).href, { with: { type: "toml" } })
            .then(async (mod) => {
              const { provider, model, ...rest } = mod.default
              if (provider && model) result.model = `${provider}/${model}`
              // kua_change: pas de `$schema` de Kilo dans le fichier repris
              result = mergeConfig(result, rest)
              // kua_change: start - ne pas écrire par-dessus un fichier abîmé, ni à moitié
              if (!(await sain(path.join(Global.Path.config, "config.json")))) return
              await ecrire(path.join(Global.Path.config, "config.json"), JSON.stringify(result, null, 2))
              // kua_change: end
              await fsNode.unlink(legacy)
            })
            .catch(() => {}),
        )
      }

      // kilocode_change // kua_change: ce qui a été lu, pas une seconde lecture
      globalStamp = yield* KilocodeGlobalConfigStamp.read(
        { readFileStringSafe: (file) => Effect.succeed(lus.get(file)) },
        Global.Path.config,
      )
      yield* annoncer // kua_change
      return result
    })

    // kilocode_change start - cache global diagnostics with the parsed config so every instance can surface them
    const loadGlobalState = Effect.fnUntraced(function* (env?: Record<string, string>) {
      const warnings: Warning[] = []
      const config = yield* loadGlobal(env, warnings)
      return { config, warnings }
    })
    // kilocode_change end

    const [cachedGlobal, invalidateGlobal] = yield* Effect.cachedInvalidateWithTTL(
      loadGlobalState().pipe(
        Effect.tapError((error) =>
          Effect.logError("failed to load global config, using defaults", { error: String(error) }),
        ),
        Effect.orElseSucceed(() => ({ config: {} as Info, warnings: [] as Warning[] })), // kilocode_change
      ),
      Duration.infinity,
    )

    // kilocode_change start - detect global config edits made by other Kilo processes
    const refreshGlobal = Effect.fnUntraced(function* () {
      const stamp = yield* KilocodeGlobalConfigStamp.read(fs, Global.Path.config)
      if (!globalStamp || stamp === globalStamp) return false
      // Keep globalStamp tied to config that loadGlobal completed. Advancing it
      // before invalidation reloads can hide a stale cached value from the next check.
      yield* invalidateGlobal
      return true
    })
    // kilocode_change end

    // kilocode_change start - instance loading also consumes cached global warnings
    const getGlobalState = Effect.fnUntraced(function* () {
      yield* refreshGlobal() // kilocode_change
      return yield* cachedGlobal
    })
    // kilocode_change end

    const getGlobal = Effect.fn("Config.getGlobal")(function* () {
      return (yield* getGlobalState()).config // kilocode_change
    })

    const ensureGitignore = Effect.fn("Config.ensureGitignore")(function* (dir: string) {
      // kilocode_change start - optional config setup must not abort tools after entering filesystem confinement or read-only locations
      yield* fs.ensureDir(dir).pipe(Effect.catchTag("PlatformError", () => Effect.void))
      // kilocode_change end
      const gitignore = path.join(dir, ".gitignore")
      const hasIgnore = yield* fs.existsSafe(gitignore)
      if (!hasIgnore) {
        yield* fs
          .writeFileString(
            gitignore,
            // kilocode_change start - added pnpm-lock.yaml, yarn.lock, agent-manager.json (not in upstream)
            [
              "node_modules",
              "package.json",
              "package-lock.json",
              "pnpm-lock.yaml",
              "bun.lock",
              "yarn.lock",
              ".gitignore",
              "agent-manager.json",
            ].join("\n"),
            // kilocode_change end
          )
          .pipe(Effect.catchTag("PlatformError", () => Effect.void)) // kilocode_change - optional gitignore write failure must not fail config load
      }
    })

    const loadInstanceState = Effect.fn("Config.loadInstanceState")(
      function* (ctx: InstanceContext, strict: boolean) {
        // kilocode_change start - warning accumulator and legacy Kilo config
        const warnings: Warning[] = notices(ctx.directory)
        // Untrusted project config may only read files inside this root (worktree, or directory for non-git projects).
        const projectRoot = ctx.worktree === "/" ? ctx.directory : ctx.worktree
        const auth = yield* authSvc.all().pipe(Effect.orDie)

        let result: Info = {}
        const legacy = yield* Effect.promise(() =>
          KilocodeConfig.loadLegacyConfigs({
            projectDir: ctx.directory,
            merge: mergeConfigConcatArrays,
          }),
        )
        result = mergeConfigConcatArrays(result, legacy.config)
        // Legacy rules are discovered from fixed global/project directories, so their paths safely identify the
        // source boundary even though the migrator returns them as one merged instruction list.
        result.instruction_origins = Object.fromEntries(
          (legacy.config.instructions ?? []).map((item) => {
            const trusted = !containsPath(item, ctx)
            return [item, { trusted, source: item, root: trusted ? undefined : projectRoot }]
          }),
        )
        warnings.push(...legacy.warnings)
        // kua_change: start - M12b-1: what each settings place may start (plugins, tools, shell, servers)
        const tri = KuaProjet.trier({
          directory: ctx.directory,
          racine: projectRoot,
          fusionner: mergeConfigConcatArrays,
          herites: legacy.serveurs,
          strict,
        })
        // M12b-2: what the user and the project each wrote of the permissions
        const droits = cumuler({
          herites: legacy.autorisations,
          fusionner: mergeConfigConcatArrays,
          fusionnerMarkdown: KilocodeConfig.mergeAgentMarkdown,
        })
        // M12b-3a: who wrote the template of each command
        const commandes = suivre(ctx.directory)
        dossierCharge(ctx.directory)
        if (legacy.workflows) commandes.workflows(legacy.workflows.commands, legacy.workflows.fichiers)
        // kua_change: end

        const orgModes = yield* Effect.promise(() => KilocodeConfig.loadOrganizationModes(auth))
        if (Object.keys(orgModes.agents).length > 0) {
          result = mergeConfigConcatArrays(result, { agent: orgModes.agents })
          droits.organisation(orgModes.agents) // kua_change: M12b-2
        }
        warnings.push(...orgModes.warnings)
        let configuredAgents = { ...(result.agent ?? {}) }
        // kilocode_change end

        const authEnv: Record<string, string> = {}
        const consoleManagedProviders = new Set<string>()
        let activeOrgName: string | undefined

        const pluginScopeForSource = Effect.fnUntraced(function* (source: string) {
          if (source.startsWith("http://") || source.startsWith("https://")) return "global"
          if (source === "KILO_CONFIG_CONTENT") return "local"
          if (containsPath(source, ctx)) return "local"
          return "global"
        })

        const mergePluginOrigins = Effect.fnUntraced(function* (
          source: string,
          // mergePluginOrigins receives raw Specs from one config source, before provenance for this merge step
          // is attached.
          list: ConfigPluginV1.Spec[] | undefined,
          // Scope can be inferred from the source path, but some callers already know whether the config should
          // behave as global or local and can pass that explicitly.
          kind?: ConfigPlugin.Scope,
        ) {
          if (!list?.length) return
          const hit = kind ?? (yield* pluginScopeForSource(source))
          tri.greffons(source, list, hit) // kua_change: M12b-1
          // Merge newly seen plugin origins with previously collected ones, then dedupe by plugin identity while
          // keeping the winning source/scope metadata for downstream installs, writes, and diagnostics.
          const plugins = ConfigPlugin.deduplicatePluginOrigins([
            ...(result.plugin_origins ?? []),
            ...list.map((spec) => ({ spec, source, scope: hit })),
          ])
          result.plugin = plugins.map((item) => item.spec)
          result.plugin_origins = plugins
        })

        // kilocode_change start
        const origins = (
          prev: Record<string, KilocodeMarkdown.Source> | undefined,
          values: readonly string[],
          trusted: boolean,
          source: string,
        ) => {
          const result = { ...prev }
          for (const value of values) {
            if (result[value]?.trusted) continue
            result[value] = { trusted, source, root: trusted ? undefined : projectRoot }
          }
          return result
        }

        const merge = Effect.fnUntraced(function* (
          source: string,
          next: Info,
          kind?: ConfigPlugin.Scope,
          sourceTrusted?: boolean,
        ) {
          const scope = kind ?? (yield* pluginScopeForSource(source))
          const trusted = sourceTrusted ?? scope === "global"
          const scoped = KilocodeConfig.scopeIndexing(SandboxConfig.scope(next, scope), scope)
          result = mergeConfigConcatArrays(tri.ceder(source, result, scoped), scoped, trusted) // kilocode_change // kua_change: M12b-2, a project's server defined again replaces the earlier one
          tri.reglages(source, scoped, scope, trusted) // kua_change: M12b-1
          droits.reglages(source, scoped, trusted) // kua_change: M12b-2
          commandes.reglages(source, scoped.command) // kua_change: M12b-3a
          if (scoped.agent) configuredAgents = mergeDeep(configuredAgents, scoped.agent)
          if (next.instructions?.length) {
            result.instruction_origins = origins(result.instruction_origins, next.instructions, trusted, source)
          }
          if (next.skills?.paths?.length) {
            result.skill_path_origins = origins(result.skill_path_origins, next.skills.paths, trusted, source)
          }
          // record which scope last set each permission + pattern. A scalar value (e.g. bash: "allow")
          // maps to pattern "*"; an object records each of its patterns. Global and project config can
          // contribute different patterns under one key, so track per pattern; later merges win.
          if (scoped.permission && typeof scoped.permission === "object") {
            const map = { ...result.permission_origins }
            for (const [key, value] of Object.entries(scoped.permission)) {
              if (value === null) continue
              const patterns = typeof value === "string" ? { "*": value } : value
              const inner = { ...map[key] }
              for (const [pattern, action] of Object.entries(patterns)) {
                if (action === null) continue
                inner[pattern] = scope
              }
              map[key] = inner
            }
            result.permission_origins = map
          }
          return yield* mergePluginOrigins(source, scoped.plugin, scope)
        })
        // kilocode_change end

        for (const [key, value] of Object.entries(auth)) {
          if (value.type === "wellknown") {
            const url = key.replace(/\/+$/, "")
            authEnv[value.key] = value.token
            const wellknownURL = `${url}/.well-known/opencode`
            // kilocode_change start
            const source = wellknownURL
            yield* Effect.gen(function* () {
              yield* Effect.logDebug("fetching remote config", { url: wellknownURL })
              const wellknown = yield* fetchRemoteJson(wellknownURL, undefined, ConfigV1.WellKnown, url)
              const remote = yield* Effect.promise(() =>
                substituteWellKnownRemoteConfig({
                  value: wellknown.remote_config,
                  dir: url,
                  source: wellknownURL,
                  env: authEnv,
                }),
              )
              const fetchedConfig = remote
                ? yield* Effect.gen(function* () {
                    yield* Effect.logDebug("fetching remote config", { url: remote.url })
                    const data = yield* fetchRemoteJson(remote.url, remote.headers, Schema.Json, url)
                    if (isRecord(data) && isRecord(data.config)) return data.config
                    if (isRecord(data)) return data
                    return yield* Effect.die(
                      new Error(`failed to decode remote config from ${remote.url}: expected object`),
                    )
                  })
                : {}
              const remoteConfig = mergeConfig(isRecord(wellknown.config) ? wellknown.config : {}, fetchedConfig)
              // kua_change: pas de `$schema` de Kilo ajouté
              const next = yield* loadConfig(
                JSON.stringify(remoteConfig),
                {
                  dir: path.dirname(source),
                  source,
                },
                authEnv,
                true, // kilocode_change - well-known org config is a trusted source
                undefined,
                warnings, // kilocode_change - retain excess-key diagnostics from trusted org config
              )
              yield* merge(source, next, "global")
              yield* Effect.logDebug("loaded remote config from well-known", { url })
            }).pipe(
              Effect.catch((err: unknown) => {
                caughtWarning(warnings, source, err)
                return Effect.logWarning("skipped remote config due to error", { url, err })
              }),
              Effect.catchDefect((err: unknown) => {
                caughtWarning(warnings, source, err)
                return Effect.logWarning("skipped remote config due to error", { url, err })
              }),
            )
            // kilocode_change end
          }
        }

        // kilocode_change start - capture global config failures as warnings
        const global = yield* (
          Object.keys(authEnv).length
            ? loadGlobal(authEnv, warnings)
            : Effect.gen(function* () {
                const state = yield* getGlobalState()
                warnings.push(...state.warnings)
                return state.config
              })
        ).pipe(
          Effect.catchDefect((err: unknown) => {
            caughtWarning(warnings, "global config", err)
            return Effect.succeed({} as Info)
          }),
        )
        // kilocode_change end
        const empreinte = globalStamp // kua_change

        yield* merge(Global.Path.config, global, "global")

        if (Flag.KILO_CONFIG) {
          // kilocode_change start - capture KILO_CONFIG failures as warnings
          yield* merge(
            Flag.KILO_CONFIG,
            // kilocode_change - KILO_CONFIG is an explicit user-provided path, trusted for {file:}/{env:}
            yield* loadFile(Flag.KILO_CONFIG, authEnv, true, undefined, warnings).pipe(
              Effect.catchDefect((err: unknown) => {
                caughtWarning(warnings, Flag.KILO_CONFIG!, err)
                return Effect.succeed({} as Info)
              }),
            ),
            undefined,
            true,
          )
          // kilocode_change end
          yield* Effect.logDebug("loaded custom config", { path: Flag.KILO_CONFIG })
        }

        if (!Flag.KILO_DISABLE_PROJECT_CONFIG) {
          // kilocode_change start - also discover kilo.json project files
          for (const name of ["kilo", "opencode"] as const) {
            for (const file of yield* ConfigPaths.files(name, ctx.directory, ctx.worktree).pipe(Effect.orDie)) {
              yield* merge(
                file,
                // kilocode_change - project config is untrusted: {env:} rejected by substitution; MCP entries with variable-bearing headers dropped pre-substitution, {file:} confined to projectRoot
                yield* loadFile(file, authEnv, false, { root: projectRoot, source: file }, warnings).pipe(
                  Effect.catchDefect((err: unknown) => {
                    caughtWarning(warnings, file, err)
                    return Effect.succeed({} as Info)
                  }),
                ),
                "local",
              )
            }
          }
          // kilocode_change end
        }

        result.agent = result.agent || {}
        result.mode = result.mode || {}
        result.plugin = result.plugin || []

        // kilocode_change start - include config directories from the primary checkout
        const directories = yield* ConfigPaths.directories(ctx.directory, ctx.worktree)
        const primary = Flag.KILO_DISABLE_PROJECT_CONFIG
          ? []
          : yield* primaryPaths(ctx.directory, ctx.worktree, [".kilocode", ".kilo"])
        // Load primary fallbacks before active-worktree config, then track them as local.
        directories.splice(1, 0, ...primary)
        const primarySet = new Set(primary)
        // kilocode_change end

        if (Flag.KILO_CONFIG_DIR) {
          yield* Effect.logDebug("loading config from KILO_CONFIG_DIR", { path: Flag.KILO_CONFIG_DIR })
        }

        const deps: Fiber.Fiber<void>[] = []

        // kilocode_change start
        for (const dir of unique(directories)) {
          const plugins: ConfigPluginV1.Spec[] = [] // kilocode_change - track file plugins contributed by this directory
          const scope = primarySet.has(dir) ? "local" : undefined
          // kilocode_change - trust {file:}/{env:} only for global-scoped config dirs, never project ones
          const dirScope = tri.portee(dir, scope ?? (yield* pluginScopeForSource(dir))) // kua_change: M12b-1, a parent folder outside git is not the user's
          const dirTrusted = dir === Flag.KILO_CONFIG_DIR || dirScope === "global"
          // kilocode_change - untrusted config dirs confine {file:} reads to projectRoot
          const dirFileScope = dirTrusted ? undefined : { root: projectRoot, source: dir }
          const dirSourceScope = dirTrusted
            ? undefined
            : { root: primarySet.has(dir) || tri.estEtranger(dir) ? path.dirname(dir) : projectRoot, source: dir } // kua_change: M12b-1, the parent folder keeps its commands and modes
          if (KilocodeConfig.isConfigDir(dir, Flag.KILO_CONFIG_DIR)) {
            for (const file of KilocodeConfig.ALL_CONFIG_FILES) {
              const source = path.join(dir, file)
              yield* Effect.logDebug(`loading config from ${source}`)
              // kilocode_change - untrusted config dirs confine {file:} reads to projectRoot
              const fileScope = dirTrusted ? undefined : { root: projectRoot, source }
              const next = yield* loadFile(source, authEnv, dirTrusted, fileScope, warnings).pipe(
                Effect.catchDefect((err: unknown) => {
                  caughtWarning(warnings, source, err)
                  return Effect.succeed({} as Info)
                }),
              )
              plugins.push(...(next.plugin ?? []))
              yield* merge(source, next, dirScope, dirTrusted)
              result.agent ??= {}
              result.mode ??= {}
              result.plugin ??= []
            }
          }
          // kilocode_change end

          yield* ensureGitignore(dir).pipe(Effect.orDie)

          // kilocode_change start - propagate parse errors to the Warning accumulator
          const sourceScopes = (names: readonly string[]) => [
            ...(dirSourceScope ? [dirSourceScope] : []),
            ...ExternalMarkdown.scopes({
              dir,
              names,
              permission: result.permission,
              origins: result.permission_origins,
            }),
          ]
          result.command = mergeDeep(
            result.command ?? {},
            yield* Effect.promise(() =>
              ConfigCommand.load(dir, warnings, dirTrusted, dirFileScope, sourceScopes(["command", "commands"]), commandes.markdown(dir)), // kua_change: M12b-3a, `commandes`
            ),
          )
          // kua_change: start - M12b-2: the same files, also kept apart by owner
          const markdown = (agents: NonNullable<Info["agent"]>) => {
            droits.markdown(dir, agents)
            return agents
          }
          // kua_change: end
          result.agent = KilocodeConfig.mergeAgentMarkdown(
            result.agent ?? {},
            yield* Effect.promise(() =>
              ConfigAgent.load(dir, warnings, dirTrusted, dirFileScope, sourceScopes(["agent", "agents"])).then(markdown), // kua_change: M12b-2
            ),
            configuredAgents,
          )
          result.agent = KilocodeConfig.mergeAgentMarkdown(
            result.agent ?? {},
            yield* Effect.promise(() =>
              ConfigAgent.loadMode(dir, warnings, dirTrusted, dirFileScope, dirSourceScope).then(markdown), // kua_change: M12b-2
            ),
            configuredAgents,
          )
          // kilocode_change end
          // kilocode_change - Auto-discovered plugins under config directories are already local files, so ConfigPlugin.load
          // returns normalized Specs and we only need to attach origin metadata here.
          const list = yield* Effect.promise(() => ConfigPlugin.load(dir))
          plugins.push(...list) // kilocode_change
          yield* mergePluginOrigins(dir, list, dirScope) // kilocode_change

          // kilocode_change start
          if (needsLocalPluginDependency(plugins)) {
            deps.push(yield* installLocalPluginDependency(npmSvc, dir, InstallationVersion, InstallationLocal))
          }
          // kilocode_change end
        }

        if (process.env.KILO_CONFIG_CONTENT) {
          // kilocode_change start - capture KILO_CONFIG_CONTENT parse failures as warnings
          const source = "KILO_CONFIG_CONTENT"
          yield* merge(
            source,
            yield* loadConfig(
              process.env.KILO_CONFIG_CONTENT,
              {
                dir: ctx.directory,
                source,
              },
              undefined,
              true, // kilocode_change - KILO_CONFIG_CONTENT is user-provided, trusted for {file:}/{env:}
              undefined,
              warnings, // kilocode_change - retain excess-key diagnostics from inline config
            ).pipe(
              Effect.tap(() => Effect.logDebug("loaded custom config from KILO_CONFIG_CONTENT")),
              Effect.map((next) => garderChoixGlobal(next, global)), // kua_change: le choix global de modèle n'est pas écrasé
              Effect.catchDefect((err: unknown) => {
                caughtWarning(warnings, source, err)
                return Effect.succeed({} as Info)
              }),
            ),
            "local",
            true,
          )
          // kilocode_change end
        }

        const activeAccount = Option.getOrUndefined(
          yield* accountSvc.active().pipe(Effect.catch(() => Effect.succeed(Option.none()))),
        )
        if (activeAccount?.active_org_id) {
          const accountID = activeAccount.id
          const orgID = activeAccount.active_org_id
          const url = activeAccount.url
          yield* Effect.gen(function* () {
            const [configOpt, tokenOpt] = yield* Effect.all(
              [accountSvc.config(accountID, orgID), accountSvc.token(accountID)],
              { concurrency: 2 },
            )
            if (Option.isSome(tokenOpt)) {
              process.env["KILO_CONSOLE_TOKEN"] = tokenOpt.value
              yield* env.set("KILO_CONSOLE_TOKEN", tokenOpt.value)
            }

            if (Option.isSome(configOpt)) {
              const source = `${url}/api/config`
              const next = yield* loadConfig(
                JSON.stringify(configOpt.value),
                {
                  dir: path.dirname(source),
                  source,
                },
                undefined,
                true, // kilocode_change - console-managed org config is a trusted source
                undefined,
                warnings, // kilocode_change - retain excess-key diagnostics from console-managed config
              )
              for (const providerID of Object.keys(next.provider ?? {})) {
                consoleManagedProviders.add(providerID)
              }
              yield* merge(source, next, "global")
            }
          }).pipe(
            Effect.withSpan("Config.loadActiveOrgConfig"),
            Effect.catch((err) =>
              Effect.logDebug("failed to fetch remote account config", {
                error: err instanceof Error ? err.message : String(err),
              }),
            ),
          )
        }

        const managedDir = ConfigManaged.managedConfigDir()
        // kilocode_change start - include kilo.json/kilo.jsonc in managed dir loading
        if (existsSync(managedDir)) {
          for (const file of KilocodeConfig.ALL_CONFIG_FILES) {
            const source = path.join(managedDir, file)
            // kilocode_change - MDM/enterprise-managed config is a trusted source
            yield* merge(source, yield* loadFile(source, undefined, true, undefined, warnings), "global")
          }
        }
        // kilocode_change end

        // macOS managed preferences (.mobileconfig deployed via MDM) override everything
        // kilocode_change start
        const managed = yield* Effect.promise(() => ConfigManaged.readManagedPreferences())
        if (managed) {
          yield* merge(
            managed.source,
            yield* loadConfig(
              managed.text,
              {
                dir: path.dirname(managed.source),
                source: managed.source,
              },
              undefined,
              true, // kilocode_change - MDM-managed preferences are a trusted source
              undefined,
              warnings, // kilocode_change - retain excess-key diagnostics from managed preferences
            ),
            "global",
          )
        }
        // kilocode_change end

        // kua_change: start - M12b-2: the same conversions for the whole, the user's part and the project's part
        const convertir = Effect.fnUntraced(function* (result: Info, utilisateur: boolean) {
        // kua_change: end
        for (const [name, mode] of Object.entries(result.mode ?? {})) {
          result.agent = mergeDeep(result.agent ?? {}, {
            [name]: {
              ...mode,
              mode: "primary" as const,
            },
          })
        }

        if (Flag.KILO_PERMISSION && utilisateur) { // kua_change: M12b-2, `utilisateur`
          try {
            result.permission = mergeDeep(result.permission ?? {}, JSON.parse(Flag.KILO_PERMISSION))
          } catch (err) {
            yield* Effect.logWarning("KILO_PERMISSION contains invalid JSON, skipping", { err })
          }
        }

        if (result.tools) {
          const perms: Record<string, ConfigPermissionV1.Action> = {}
          for (const [tool, enabled] of Object.entries(result.tools)) {
            const action: ConfigPermissionV1.Action = enabled ? "allow" : "deny"
            if (tool === "write" || tool === "edit" || tool === "patch") {
              perms.edit = action
              continue
            }
            perms[tool] = action
          }
          result.permission = mergeDeep(perms, result.permission ?? {})
        }
        // kua_change: start - M12b-2
        })
        yield* convertir(result, true)
        yield* convertir(droits.piles.utilisateur, true)
        yield* convertir(droits.piles.projet, false)
        const autorisations = droits.finir()
        if (autorisations) result.autorisations = autorisations
        const principaux = droits.principaux()
        if (principaux && result.experimental) result.experimental = { ...result.experimental, primary_tools: principaux }
        // A machine-wide deletion: the user's own policy, never the project's
        const conservation = droits.conservation()
        if (conservation) result.retention = conservation
        else delete result.retention
        // kua_change: end

        if (!result.username) {
          try {
            result.username = os.userInfo().username || "user"
          } catch (err) {
            yield* Effect.logWarning("failed to read system username, using fallback", { err })
            result.username = "user"
          }
        }

        if (result.autoshare === true && !result.share) {
          result.share = "auto"
        }

        if (Flag.KILO_DISABLE_AUTOCOMPACT) {
          result.compaction = { ...result.compaction, auto: false }
        }
        if (Flag.KILO_DISABLE_PRUNE) {
          result.compaction = { ...result.compaction, prune: false }
        }
        // kua_change: start - M12b-1: with the sandbox on, a project's programs do not run outside it
        const fini = yield* Effect.promise(() => tri.finir(result, unique(directories), warnings))
        result = fini.reglages
        result.commandes_siennes = commandes.finir() // M12b-3a
        result.reglages_perdus = KuaReglages.perdus(warnings)
        // kua_change: end
        // kilocode_change start — inject Kilo default plugins into both plugin list and origins
        KilocodeDefaultPlugins.apply(result, { disabled: Flag.KILO_DISABLE_DEFAULT_PLUGINS, log })
        // kilocode_change end

        return {
          aReprendre: tri.aReprendre(result), // kua_change: M12b-1
          config: result,
          directories,
          deps,
          warnings: fini.avertissements, // kilocode_change // kua_change: M12b-1
          empreinte, // kua_change
          consoleState: {
            consoleManagedProviders: Array.from(consoleManagedProviders),
            activeOrgName,
            switchableOrgCount: 0,
          },
        }
      },
      Effect.provideService(FSUtil.Service, fs),
    )

    const state = yield* InstanceState.make<State>(
      Effect.fn("Config.state")(function* (ctx) {
        // kua_change: start - M12b-1: read again when a parent folder outside git was taken for the user's
        const lire = (strict: boolean) =>
          loadInstanceState(ctx, strict).pipe(Effect.provideService(Git.Service, git), Effect.orDie) // kilocode_change
        const lus = yield* lire(false)
        return lus.aReprendre ? yield* lire(true) : lus
        // kua_change: end
      }),
    )

    // kua_change: start - un autre lecteur a pu relire les réglages globaux avant : ceux de ce dossier, et ses avis, suivent aussi
    const relireSiChange = Effect.fnUntraced(function* () {
      const relu = yield* refreshGlobal()
      if (!relu && (yield* InstanceState.use(state, (s) => s.empreinte)) === globalStamp) return
      yield* InstanceState.invalidate(state).pipe(Effect.catchCause(() => Effect.void))
    })
    // kua_change: end

    const get = Effect.fn("Config.get")(function* () {
      yield* relireSiChange() // kilocode_change - reload instance config when global config changed elsewhere // kua_change
      return yield* InstanceState.use(state, (s) => s.config)
    })

    const directories = Effect.fn("Config.directories")(function* () {
      return yield* InstanceState.use(state, (s) => s.directories)
    })

    const getConsoleState = Effect.fn("Config.getConsoleState")(function* () {
      return yield* InstanceState.use(state, (s) => s.consoleState)
    })

    const waitForDependencies = Effect.fn("Config.waitForDependencies")(function* () {
      yield* InstanceState.useEffect(state, (s) =>
        Effect.forEach(s.deps, Fiber.join, { concurrency: "unbounded" }).pipe(Effect.asVoid),
      )
    })

    const update = Effect.fn("Config.update")(function* (config: Info) {
      // kilocode_change start - delegate Kilo project config update behavior.
      // Kilo's updateProjectConfig already reads the raw file (read: readConfigFile)
      // and patches JSONC in place, so upstream's raw-text merge fix is covered.
      const ctx = yield* InstanceState.context
      yield* KilocodeConfig.updateProjectConfig({
        fs,
        directory: ctx.directory,
        worktree: ctx.worktree,
        config,
        read: readConfigFile,
        parse: (input, file) =>
          ConfigParse.schema(
            ConfigV1.Info,
            ConfigV2Compat.lower(normalizeLoadedConfig(ConfigParse.jsonc(input, file), file), file).value,
            file,
          ),
        patch: (input, patch) => patchJsonc(input, patch),
        writable,
      })
      yield* InstanceState.invalidate(state)
      yield* Effect.sync(() =>
        GlobalBus.emit("event", {
          directory: ctx.directory,
          payload: {
            type: Event.ConfigUpdated.type,
            properties: { sandbox: Object.hasOwn(config, "sandbox") },
          },
        }),
      )
    })

    const warnings = Effect.fn("Config.warnings")(function* () {
      yield* relireSiChange() // kua_change
      const dossier = yield* InstanceState.directory // kua_change
      const tardifs = [...avisDe(dossier), ...avisDesSecrets(dossier)] // kua_change: M12b-3b, and the files of secrets left unchecked
      return yield* InstanceState.use(state, (s) => [...s.warnings, ...ReservedCommand.warnings(s.config.command), ...tardifs]) // kua_change
    })
    // kilocode_change end

    const invalidate = Effect.fn("Config.invalidate")(function* () {
      yield* invalidateGlobal
      yield* InstanceState.invalidate(state).pipe(Effect.catchCause(() => Effect.void)) // kilocode_change
    })

    // kilocode_change start - add dispose option to skip Instance.disposeAll for permission-only changes
    const updateGlobal = Effect.fn("Config.updateGlobal")(function* (config: Info, options?: { dispose?: boolean }) {
      const dispose = options?.dispose ?? true
      // kilocode_change end
      const file = globalConfigFile()
      // kilocode_change start - serialize read-merge-write so concurrent approvals cannot lose rules
      const result = yield* flock
        .withLock(
          Effect.gen(function* () {
            // kua_change: start - rien n'est écrit dans un fichier abîmé, ni ailleurs quand c'est le fichier principal
            yield* Effect.promise(() => exigerSain(file))
            const files = yield* Effect.filter(
              KilocodeConfig.GLOBAL_CONFIG_FILES.map((name) => path.join(Global.Path.config, name)).filter((un) => un !== file),
              (un) => Effect.promise(() => sain(un)),
            )
            const before = aCompleter((yield* readConfigFile(file)) ?? "")
            // kua_change: end
            const patch = writableGlobal(config)
            // Reads merge every global config file, so delete sentinels must be
            // removed from all of them, not just the primary write target.
            const propagated = yield* KilocodeConfig.propagateUnset({
              fs,
              files, // kua_change
              exclude: file,
              patch,
            })

            if (!file.endsWith(".jsonc")) {
              // Lower V2 native settings while keeping Kilo read-merge-write behavior.
              const existing = normalizeLoadedConfig(ConfigParse.jsonc(before, file), file)
              const merged = KilocodeConfig.preserve(existing, patch, file)
              const next = yield* decodeConfig(merged, file)
              const serialized = JSON.stringify(merged, null, 2)
              const changed = serialized !== before || propagated
              if (serialized !== before) yield* Effect.promise(() => ecrire(file, serialized)) // kua_change
              return { next, changed }
            }

            const updated = patchJsonc(before, patch)
            const next = yield* decodeConfig(ConfigParse.jsonc(updated, file), file) // Lower V2 native settings for the returned info.
            const changed = updated !== before || propagated
            if (updated !== before) yield* Effect.promise(() => ecrire(file, updated)) // kua_change
            return { next, changed }
          }),
          `config:global:${path.resolve(Global.Path.config)}`,
        )
        .pipe(Effect.orDie)
      const next = result.next
      const changed = result.changed
      const sandboxChanged = changed && Object.hasOwn(config, "sandbox")
      // kilocode_change end

      if (changed || !dispose) annoncee = "" // kua_change
      // kilocode_change start - skip dispose when caller opts out
      if (!dispose) {
        yield* invalidateGlobal
        yield* InstanceState.invalidate(state).pipe(Effect.catchCause(() => Effect.void))
        yield* Effect.sync(() =>
          GlobalBus.emit("event", {
            directory: "global",
            payload: {
              type: Event.ConfigUpdated.type,
              properties: { sandbox: sandboxChanged },
            },
          }),
        ).pipe(Effect.catchCause(() => Effect.void))
        return { info: next, changed }
      }
      // kilocode_change end

      if (changed) yield* invalidate()
      // kilocode_change start - hot-reload global config changes in the active instance
      if (changed) {
        yield* InstanceState.invalidate(state).pipe(Effect.catchCause(() => Effect.void))
        yield* Effect.sync(() =>
          GlobalBus.emit("event", {
            directory: "global",
            payload: {
              type: Event.ConfigUpdated.type,
              properties: { sandbox: sandboxChanged },
            },
          }),
        ).pipe(Effect.catchCause(() => Effect.void))
      }
      // kilocode_change end
      return { info: next, changed }
    })

    return Service.of({
      get,
      getGlobal,
      getConsoleState,
      update,
      updateGlobal,
      invalidate,
      directories,
      waitForDependencies,
      warnings, // kilocode_change
    })
  }),
)

export const node = LayerNode.make({
  service: Service,
  layer: layer,
  deps: [FSUtil.node, Auth.node, Account.node, Env.node, Npm.node, httpClient, Git.node, EffectFlock.node], // kilocode_change
})

export * as Config from "./config"
