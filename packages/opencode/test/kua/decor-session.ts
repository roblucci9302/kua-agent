// kua_change: décor des essais du bac à sable (M12a, M12c-a) : la chaîne entière du moteur, comme quand le modèle appelle
// ses outils. `SessionTools.resolve` donne les outils, l'état de la session donne le bac, le vrai service des permissions
// pose la question. L'essai répond comme l'écran.
import { Cause, Effect, Exit, Fiber, Layer, Logger } from "effect"
import type { Tool as AITool } from "ai"
import { HttpClient } from "effect/unstable/http"
import type { ChildProcessSpawner } from "effect/unstable/process/ChildProcessSpawner"
import { CurrentProxyFactory, startProxy, type ProxyFactory } from "@kilocode/sandbox"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { ProjectV2 } from "@opencode-ai/core/project"
import { Agent } from "@/agent/agent"
import { Auth } from "@/auth"
import type { Info as Reglages } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import { Env } from "@/env"
import { builtin } from "@/kilocode/sandbox/network"
import { BackgroundProcessTool } from "@/kilocode/tool/background-process"
import { LieuxCourants } from "@/kua/bac"
import { MCP } from "@/mcp"
import { Permission } from "@/permission"
import { Session } from "@/session/session"
import { MessageID, SessionID } from "@/session/schema"
import { SessionTools } from "@/session/tools"
import { ToolRegistry } from "@/tool/registry"
import { ShellTool } from "@/tool/shell"
import * as Tool from "@/tool/tool"
import { WebFetchTool } from "@/tool/webfetch"
import { WebSearchTool } from "@/tool/websearch"
import { WriteTool } from "@/tool/write"
import { ProviderTest } from "../fake/provider"
import { TestConfig } from "../fixture/config"
import { provideInstance } from "../fixture/fixture"
import type { Monde } from "./decor-bac"
import { couche } from "./decor-outils"

const modele = ProviderTest.model()

/** Ce qu'un essai change au moteur ordinaire de l'application. */
export interface Options {
  /** Les permissions de l'agent ; sans elles, tout lui est permis. */
  readonly permission?: Parameters<typeof Permission.fromConfig>[0]
  /** L'agent que donne le vrai `Agent.Service` (M12c-c), à la place de celui du décor ; `permission` ne sert plus alors. */
  readonly agent?: Agent.Info
  /** Les règles que porte cette conversation. */
  readonly conversation?: Permission.Ruleset
  /** Un outil de plus, tel qu'un greffon l'ajoute. */
  readonly ajoute?: Tool.Def
  /** Reçoit ce que le fil montre de chaque appel. */
  readonly fil?: (metadata: unknown) => void
  readonly reglages?: Reglages
  /** La conversation d'un sous-agent nomme celle qui l'a lancé. */
  readonly parent?: SessionID
  /** Le dossier ouvert, quand ce n'est pas le projet du décor. */
  readonly dossier?: string
  /** Celui qui lance vraiment les commandes ; sans lui, celui du moteur. */
  readonly lanceur?: Layer.Layer<ChildProcessSpawner>
  /** Celui qui ouvre les relais du réseau filtré (M12c-2) ; sans lui, celui du moteur. */
  readonly relais?: ProxyFactory
  /** Internet, tel que le voient `webfetch` et `websearch` ; sans lui, l'agent n'a pas ces deux outils. */
  readonly web?: {
    readonly http: HttpClient.HttpClient
    readonly recherche?: "exa" | "parallel" | "kilo-exa"
    /** La clé Exa que l'utilisateur a posée lui-même. */
    readonly cleExa?: string
  }
  /** Reçoit chaque ligne que le moteur écrit au journal pendant la scène. */
  readonly journal?: unknown[]
}

function agentDe({ agent, permission = { "*": "allow", sandbox_escalation: "allow" } }: Options): Agent.Info {
  return agent ?? { name: "code", mode: "primary", permission: Permission.fromConfig(permission), options: {} }
}

function sessionDe(id: SessionID, dossier: string, { parent, conversation }: Options): Session.Info {
  return {
    id,
    slug: "kua-bac",
    projectID: ProjectV2.ID.make("kua-bac"),
    directory: dossier,
    title: "Bac",
    version: "essai",
    time: { created: 0, updated: 0 },
    ...(parent ? { parentID: parent } : {}),
    ...(conversation ? { permission: [...conversation] } : {}),
  }
}

function moteur(session: Session.Info, agent: Agent.Info, { reglages = {}, lanceur, ajoute, web }: Options) {
  const base = Layer.mergeAll(
    couche,
    AppNodeBuilder.build(Permission.node),
    TestConfig.layer({ get: () => Effect.succeed(reglages) }),
    Layer.mock(Agent.Service)({ get: () => Effect.succeed(agent) }),
    Layer.mock(Session.Service)({ get: () => Effect.succeed(session) }),
    Layer.mock(MCP.Service)({ tools: () => Effect.succeed({}), clients: () => Effect.succeed({}) }),
    Layer.succeed(HttpClient.HttpClient, web?.http ?? HttpClient.make(() => Effect.die(new Error("aucun réseau ici")))),
    Layer.mock(Env.Service)({
      get: (nom) =>
        Effect.succeed(nom === "KILO_WEBSEARCH_PROVIDER" ? web?.recherche : nom === "EXA_API_KEY" ? web?.cleExa : undefined),
    }),
    Layer.mock(Auth.Service)({
      get: () => Effect.succeed(web?.recherche === "kilo-exa" ? new Auth.Api({ type: "api", key: "jeton-invente" }) : undefined),
    }),
    lanceur ?? Layer.empty,
  )
  return Layer.effect(
    ToolRegistry.Service,
    Effect.gen(function* () {
      const outils = [
        builtin(yield* ShellTool.pipe(Effect.flatMap(Tool.init))),
        builtin(yield* WriteTool.pipe(Effect.flatMap(Tool.init))),
        builtin(yield* BackgroundProcessTool.pipe(Effect.flatMap(Tool.init))),
        ...(web
          ? [
              builtin(yield* WebFetchTool.pipe(Effect.flatMap(Tool.init))),
              builtin(yield* WebSearchTool.pipe(Effect.flatMap(Tool.init))),
            ]
          : []),
        ...(ajoute ? [ajoute] : []),
      ]
      return ToolRegistry.Service.of({
        ids: () => Effect.succeed(outils.map((outil) => outil.id)),
        all: () => Effect.succeed(outils),
        named: () => Effect.die(new Error("inutile ici")),
        tools: () => Effect.succeed(outils),
      })
    }),
  ).pipe(Layer.provideMerge(base))
}

const inutile = () => Effect.die(new Error("inutile ici"))

/** Ce que ce moteur met à la portée d'un essai. */
export type Services = Layer.Success<ReturnType<typeof moteur>>

const outilsDuMoteur = Effect.fn(function* (session: Session.Info, agent: Agent.Info, { fil }: Options) {
  const ici = yield* InstanceState.context
  const outils = yield* SessionTools.resolve({
    agent,
    model: modele,
    session,
    processor: {
      message: {
        id: MessageID.make("msg_kua_bac"),
        role: "assistant",
        parentID: MessageID.make("msg_kua_bac_parent"),
        sessionID: session.id,
        mode: agent.name,
        agent: agent.name,
        path: { cwd: ici.directory, root: ici.worktree },
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        modelID: modele.id,
        providerID: modele.providerID,
        time: { created: 0 },
      },
      metadata: (_, change) => Effect.sync(() => fil?.(change)),
      completeToolCall: () => Effect.void,
    },
    namedAgentTypes: [],
    messages: [],
    promptOps: { cancel: inutile, resolvePromptParts: inutile, prompt: inutile },
    memoryCache: {},
  })
  const { bash, write, background_process: fond } = outils
  if (!bash || !write || !fond) return yield* Effect.die(new Error("outil absent"))
  return { bash, write, fond, tous: outils }
})

export function lancer(outil: AITool, id: string, appel: Record<string, unknown>) {
  return Effect.tryPromise(async () =>
    outil.execute?.(appel, { toolCallId: id, messages: [], abortSignal: new AbortController().signal }),
  )
}

export const enAttente = Effect.fn(function* (nombre: number) {
  const permission = yield* Permission.Service
  for (let essai = 0; essai < 500; essai++) {
    const liste = yield* permission.list()
    if (liste.length === nombre) return liste
    yield* Effect.sleep("20 millis")
  }
  return yield* Effect.die(new Error(`jamais ${nombre} demande(s) en attente`))
})

export type Demande = Permission.Request
/** `jamais` : les motifs que l'utilisateur refuse pour toujours, sur la même carte. */
export type Reponse = Omit<Permission.ReplyInput, "requestID"> & { readonly jamais?: string[] }
export const CLIC: Reponse = { reply: "once", interactive: true }

/** `Effect.tryPromise` range l'erreur de l'outil dans la sienne. */
const causeDe = (erreur: unknown) => (erreur instanceof Error && erreur.cause ? String(erreur.cause) : "")

/** Un appel d'outil par le modèle ; `repondre` dit, à chaque question, les réponses qui arrivent, dans l'ordre. */
export const dialoguer = Effect.fn(function* (
  outil: AITool,
  appel: Record<string, unknown>,
  repondre: (demande: Demande) => readonly Reponse[] = () => [],
) {
  const permission = yield* Permission.Service
  const demandes: Demande[] = []
  const ecran = yield* Effect.forkChild(
    Effect.gen(function* () {
      while (true) {
        for (const demande of yield* permission.list()) {
          if (demandes.some(({ id }) => id === demande.id)) continue
          demandes.push(demande)
          const reponses = repondre(demande)
          if (reponses.length === 0) return yield* Effect.die(new Error(`question inattendue : ${demande.permission}`))
          for (const { jamais, ...reponse } of reponses) {
            if (jamais) yield* permission.saveAlwaysRules({ requestID: demande.id, deniedAlways: jamais })
            yield* permission.reply({ requestID: demande.id, ...reponse })
          }
        }
        yield* Effect.sleep("10 millis")
      }
    }),
  )
  const issue = yield* Effect.raceFirst(
    lancer(outil, `appel-${Math.random()}`, appel).pipe(Effect.exit),
    Fiber.join(ecran),
  )
  yield* Fiber.interrupt(ecran)
  const rendu: unknown = Exit.isSuccess(issue) ? issue.value : undefined
  const texte = Exit.isFailure(issue)
    ? `refus : ${String(Cause.squash(issue.cause))} ${causeDe(Cause.squash(issue.cause))}`
    : typeof rendu === "object" && rendu !== null && "output" in rendu
      ? String(rendu.output)
      : JSON.stringify(rendu)
  /** Ce que l'outil a rendu, ou la raison de son refus. */
  return { demandes, texte }
})

/** Une conversation dans ce monde : `corps` y appelle les outils et répond aux questions. */
export function scene<A, E>(
  monde: Monde,
  nom: string,
  corps: (bash: AITool, write: AITool, fond: AITool, tous: Readonly<Record<string, AITool>>) => Effect.Effect<A, E, Services>,
  options: Options = {},
) {
  process.env.HOME = monde.maison
  const dossier = options.dossier ?? monde.projet
  const session = sessionDe(SessionID.make(`ses_kua_bac_${nom}`), dossier, options)
  const agent = agentDe(options)
  return Effect.runPromise(
    provideInstance(dossier)(
      Effect.flatMap(outilsDuMoteur(session, agent, options), ({ bash, write, fond, tous }) => corps(bash, write, fond, tous)),
    ).pipe(
      Effect.provide(moteur(session, agent, options)),
      Effect.provideService(LieuxCourants, monde.lieux),
      Effect.provideService(CurrentProxyFactory, options.relais ?? startProxy),
      Effect.provide(
        options.journal
          ? Logger.layer([Logger.make<unknown, void>(({ message }) => void options.journal?.push(message))])
          : Layer.empty,
      ),
    ),
  )
}
