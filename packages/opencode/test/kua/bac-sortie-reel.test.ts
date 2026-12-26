// kua_change: sortir du bac, une commande à la fois, tenu pour de vrai par macOS (M12a, partie F). Ne tourne que sur Mac.
//
// La couture : la chaîne entire du moteur, comme quand le modèle appelle ses outils. `SessionTools.resolve` donne `bash`,
// l'état de la session donne le bac, le vrai service des permissions pose la question. L'essai répond comme l'écran.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Exit, Layer } from "effect"
import type { Tool as AITool } from "ai"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { ProjectV2 } from "@opencode-ai/core/project"
import { Agent } from "@/agent/agent"
import { InstanceState } from "@/effect/instance-state"
import { builtin } from "@/kilocode/sandbox/network"
import { LieuxCourants } from "@/kua/bac"
import { MCP } from "@/mcp"
import { Permission } from "@/permission"
import { Session } from "@/session/session"
import { MessageID, SessionID } from "@/session/schema"
import { SessionTools } from "@/session/tools"
import { ToolRegistry } from "@/tool/registry"
import { ShellTool } from "@/tool/shell"
import * as Tool from "@/tool/tool"
import { WriteTool } from "@/tool/write"
import { ProviderTest } from "../fake/provider"
import { TestConfig } from "../fixture/config"
import { disposeAllInstances, provideInstance } from "../fixture/fixture"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { couche } from "./decor-outils"

const DELAI = 60_000
const RAISON = "Le bac refuse d'écrire dans l'autre dossier."
const HOME_REEL = process.env.HOME
const CLIENT_REEL = process.env.KILO_CLIENT

beforeAll(() => {
  if (process.platform !== "darwin") throw new Error("cet essai prouve le bac de macOS : il ne tourne que sur Mac")
  // Comme lancé par l'application : sans aucun réglage, le bac est allumé.
  process.env.KILO_CLIENT = "vscode"
})

afterAll(async () => {
  process.env.HOME = HOME_REEL
  if (CLIENT_REEL === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = CLIENT_REEL
  await disposeAllInstances()
  detruireMondes()
})

const modele = ProviderTest.model()
const agent: Agent.Info = {
  name: "code",
  mode: "primary",
  permission: Permission.fromConfig({ "*": "allow", sandbox_escalation: "allow" }),
  options: {},
}

function sessionDe(monde: Monde, id: SessionID): Session.Info {
  return {
    id,
    slug: "kua-bac-sortie",
    projectID: ProjectV2.ID.make("kua-bac"),
    directory: monde.projet,
    title: "Sortie du bac",
    version: "essai",
    time: { created: 0, updated: 0 },
  }
}

function moteur(session: Session.Info) {
  const base = Layer.mergeAll(
    couche,
    AppNodeBuilder.build(Permission.node),
    TestConfig.layer({ get: () => Effect.succeed({}) }),
    Layer.mock(Agent.Service)({ get: () => Effect.succeed(agent) }),
    Layer.mock(Session.Service)({ get: () => Effect.succeed(session) }),
    Layer.mock(MCP.Service)({ tools: () => Effect.succeed({}), clients: () => Effect.succeed({}) }),
  )
  return Layer.effect(
    ToolRegistry.Service,
    Effect.gen(function* () {
      const outils = [
        builtin(yield* ShellTool.pipe(Effect.flatMap(Tool.init))),
        builtin(yield* WriteTool.pipe(Effect.flatMap(Tool.init))),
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

const outilsDuMoteur = Effect.fn(function* (session: Session.Info) {
  const ici = yield* InstanceState.context
  const outils = yield* SessionTools.resolve({
    agent,
    model: modele,
    session,
    processor: {
      message: {
        id: MessageID.make("msg_kua_bac_sortie"),
        role: "assistant",
        parentID: MessageID.make("msg_kua_bac_sortie_parent"),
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
      metadata: () => Effect.void,
      completeToolCall: () => Effect.void,
    },
    namedAgentTypes: [],
    messages: [],
    promptOps: { cancel: inutile, resolvePromptParts: inutile, prompt: inutile },
    memoryCache: {},
  })
  const { bash, write } = outils
  if (!bash || !write) return yield* Effect.die(new Error("outil absent"))
  return { bash, write }
})

function appeler(outil: AITool, id: string, command: string, raison?: string) {
  return lancer(outil, id, { command, description: "essai", ...(raison ? { outside_sandbox: raison } : {}) })
}

function lancer(outil: AITool, id: string, appel: Record<string, string>) {
  return Effect.tryPromise(async () =>
    outil.execute?.(appel, { toolCallId: id, messages: [], abortSignal: new AbortController().signal }),
  )
}

const enAttente = Effect.fn(function* (nombre: number) {
  const permission = yield* Permission.Service
  for (let essai = 0; essai < 500; essai++) {
    const liste = yield* permission.list()
    if (liste.length === nombre) return liste
    yield* Effect.sleep("20 millis")
  }
  return yield* Effect.die(new Error(`jamais ${nombre} demande(s) en attente`))
})

function scene<A, E>(
  monde: Monde,
  nom: string,
  corps: (bash: AITool, write: AITool) => Effect.Effect<A, E, Permission.Service>,
) {
  process.env.HOME = monde.maison
  const session = sessionDe(monde, SessionID.make(`ses_kua_bac_sortie_${nom}`))
  return Effect.runPromise(
    provideInstance(monde.projet)(
      Effect.flatMap(outilsDuMoteur(session), ({ bash, write }) => corps(bash, write)),
    ).pipe(
      Effect.provide(moteur(session)),
      Effect.provideService(LieuxCourants, monde.lieux),
    ),
  )
}

describe("kua bac reel : sortie", () => {
  test("acceptée, la commande écrit dehors ; la suivante, sans accord, n'y arrive plus", async () => {
    const monde = creerMonde()
    // Le témoin est dans le projet : chaque commande a vraiment tourné.
    const ecrire = (nom: string) => `echo ${nom} >> temoin; echo ${nom} > ${monde.dehors}/${nom}; echo ${nom} >> temoin`
    await scene(monde, "suite", (bash) =>
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        yield* appeler(bash, "avant", ecrire("avant"))
        const [, sortie] = yield* Effect.all(
          [
            Effect.gen(function* () {
              const demande = (yield* enAttente(1))[0]!
              expect(demande.metadata["command"]).toBe(ecrire("accepte"))
              yield* permission.reply({ requestID: demande.id, reply: "always", interactive: true })
            }),
            appeler(bash, "accepte", ecrire("accepte"), RAISON),
          ],
          { concurrency: "unbounded" },
        )
        expect(sortie).toBeDefined()
        yield* appeler(bash, "apres", ecrire("apres"))
      }),
    )
    const temoin = ["avant", "accepte", "apres"].flatMap((nom) => [nom, nom]).join("\n") + "\n"
    expect(readFileSync(path.join(monde.projet, "temoin"), "utf8")).toBe(temoin)
    expect(["avant", "accepte", "apres"].map((nom) => existsSync(path.join(monde.dehors, nom)))).toEqual([
      false,
      true,
      false,
    ])
  }, DELAI)

  test("pendant qu'une commande tourne dehors, une autre reste dans le bac ; un refus n'exécute rien", async () => {
    const monde = creerMonde()
    await scene(monde, "parallele", (bash) =>
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        // La commande acceptée attend que l'autre ait fini d'essayer : les deux tournent bien ensemble.
        const dehors = `until [ -e fini ]; do sleep 0.1; done; echo x > ${monde.dehors}/accepte`
        const dedans = `echo x > ${monde.dehors}/voisine; echo x > fini`
        yield* Effect.all(
          [
            appeler(bash, "accepte", dehors, RAISON),
            Effect.gen(function* () {
              yield* permission.reply({ requestID: (yield* enAttente(1))[0]!.id, reply: "once", interactive: true })
              yield* appeler(bash, "voisine", dedans)
            }),
          ],
          { concurrency: "unbounded" },
        )
        const [refusee] = yield* Effect.all(
          [
            appeler(bash, "refusee", `echo x > temoin-refus; echo x > ${monde.dehors}/refusee`, RAISON).pipe(Effect.exit),
            Effect.gen(function* () {
              yield* permission.reply({ requestID: (yield* enAttente(1))[0]!.id, reply: "reject" })
            }),
          ],
          { concurrency: "unbounded" },
        )
        expect(Exit.isFailure(refusee)).toBe(true)
      }),
    )
    expect(existsSync(path.join(monde.projet, "fini"))).toBe(true)
    expect(["accepte", "voisine", "refusee"].map((nom) => existsSync(path.join(monde.dehors, nom)))).toEqual([
      true,
      false,
      false,
    ])
    expect(existsSync(path.join(monde.projet, "temoin-refus"))).toBe(false)
  }, DELAI)

  test("les réglages de l'éditeur : l'outil d'écriture du moteur demande, un clic suffit, pour ce fichier et cette fois", async () => {
    const monde = creerMonde()
    const reglages = path.join(monde.projet, ".vscode", "settings.json")
    mkdirSync(path.dirname(reglages))
    writeFileSync(reglages, "avant")
    await scene(monde, "editeur", (bash, write) =>
      Effect.gen(function* () {
        const permission = yield* Permission.Service
        const ecrire = (id: string, reply: "once" | "reject") =>
          Effect.all(
            [
              lancer(write, id, { filePath: reglages, content: id }).pipe(Effect.exit),
              Effect.gen(function* () {
                const demande = (yield* enAttente(1))[0]!
                expect([demande.permission, demande.metadata["editorSettings"]]).toEqual(["edit", true])
                yield* permission.reply({ requestID: demande.id, reply, interactive: true })
              }),
            ],
            { concurrency: "unbounded" },
          )
        yield* ecrire("refuse", "reject")
        expect(readFileSync(reglages, "utf8")).toBe("avant")
        yield* ecrire("accepte", "once")
        expect(readFileSync(reglages, "utf8")).toBe("accepte")
        yield* appeler(bash, "commande", "echo x > .vscode/settings.json; echo x > .vscode/mcp.json; echo x > temoin")
      }),
    )
    expect(existsSync(path.join(monde.projet, "temoin"))).toBe(true)
    expect(readFileSync(reglages, "utf8")).toBe("accepte")
    expect(existsSync(path.join(monde.projet, ".vscode", "mcp.json"))).toBe(false)
  }, DELAI)
})
