// kua : une conversation annexe (une question posée à côté) lit et cherche, rien d'autre, et jamais plus que sa principale.
// Couture : le vrai service de conversation (SessionPrompt), les vrais outils et les vraies permissions, face à un faux
// modèle ; on regarde les outils qu'il reçoit, ce qu'ils lui rendent, et ce qui a bougé sur le disque. L'annexe se reconnaît
// à une règle de droits. Dans le même cas, une conversation ordinaire garde son comportement.
import { afterAll, afterEach, describe, expect } from "bun:test"
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Effect, Exit, Fiber, Layer, type Scope } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { RepositoryCache } from "@opencode-ai/core/repository-cache"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { KiloMemory } from "@kilocode/kilo-memory/effect"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import type { Bus } from "@/bus"
import { Command } from "@/command"
import { Config } from "@/config/config"
import { AppRuntime } from "@/effect/app-runtime"
import { EffectBridge } from "@/effect/bridge"
import { InstanceState } from "@/effect/instance-state"
import { EventV2Bridge } from "@/event-v2-bridge"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { installMemoryRuntime } from "@/kilocode/memory/runtime"
import { MemoryLifecycle } from "@/kilocode/memory/turn"
import { KiloSession } from "@/kilocode/session"
import { Permission } from "@/permission"
import type { Provider } from "@/provider/provider"
import { SessionCompaction } from "@/session/compaction"
import { SessionPrompt } from "@/session/prompt"
import type { MessageV2 } from "@/session/message-v2"
import { MessageID, PartID, SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import type { SessionSummary } from "@/session/summary"
import { Token } from "@/util/token"
import { disposeAllInstances, provideTmpdirInstance, provideTmpdirServer } from "../fixture/fixture"
import { awaitWithTimeout, pollWithTimeout, testEffect } from "../lib/effect"
import { reply, TestLLMServer } from "../lib/llm-server"
import { reglerLUtilisateur, rendreLaMachine } from "./decor-agent"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { poser } from "./decor-projet"

/** Les dépôts de référence que les questions font télécharger. */
const telecharges: string[] = []
const depots = Layer.mock(RepositoryCache.Service, {
  ensure: ({ reference: { remote } }) =>
    Effect.sync(() => {
      telecharges.push(remote)
      return { repository: remote, host: "", remote, localPath: "", status: "refreshed" as const }
    }),
})

const couche = LayerNode.compile(
  LayerNode.group([
    SessionPrompt.node,
    SessionCompaction.node,
    SessionProjector.node,
    Session.node,
    SessionStatus.node,
    Permission.node,
    Command.node,
    Config.node,
    BackgroundJob.node,
    EventV2Bridge.node,
    Database.node,
    CrossSpawnSpawner.node,
    LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] }),
    LayerNode.make({ service: MemoryService.Service, layer: MemoryService.layer, deps: [] }),
  ]),
  [
    [KiloSessions.node, KiloSessions.testLayer],
    [RepositoryCache.node, depots],
  ],
)
const it = testEffect(couche)

afterEach(async () => {
  await disposeAllInstances()
  rendreLaMachine()
  detruireMondes()
})
afterAll(async () => {
  await AppRuntime.dispose()
})

const DELAI = "20 seconds"
const DUREE_MAX = 60_000
const MODELE = { providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test-model") }
const LECTURE = ["glob", "grep", "read"]
/** Ce que dit tout refus propre à une annexe. */
const REFUS = "side conversation"

const config = (snapshot: boolean, fenetre: number) => (url: string) => ({
  model: "test/test-model",
  enabled_providers: ["test"],
  snapshot,
  provider: {
    test: {
      npm: "@ai-sdk/openai-compatible",
      models: { "test-model": { name: "Test", limit: { context: fenetre, output: 10000 } } },
      options: { apiKey: "test-key", baseURL: url },
    },
  },
})

interface Decor {
  readonly reglages?: (monde: Monde) => object
  readonly snapshot?: boolean
  readonly git?: boolean
  readonly fenetre?: number
}

/** Un essai dans un projet neuf, suivi par git. `reglages` : ceux de l'utilisateur ; `fenetre` : celle du modèle. */
const essai = <E>(
  nom: string,
  corps: (dir: string) => Effect.Effect<void, E, Layer.Success<typeof couche> | Scope.Scope>,
  { reglages, snapshot = false, git = true, fenetre = 100_000 }: Decor = {},
) =>
  it.live(
    nom,
    () => {
      if (reglages) {
        const monde = creerMonde()
        reglerLUtilisateur(monde, reglages(monde))
      }
      return provideTmpdirServer(({ dir }) => corps(dir), { git, config: config(snapshot, fenetre) })
    },
    DUREE_MAX,
  )

// --- Les conversations ------------------------------------------------------------------------------------------------

const regle = (permission: string, pattern: string, action: Permission.Action): Permission.Rule => ({ permission, pattern, action })
const marque = (principale: string) => regle("kua_annexe", principale, "deny")

/** Un titre donné : le moteur n'en demande pas un au modèle. */
const ordinaire = Effect.fn(function* (permission: Permission.Rule[] = [], agent = "code") {
  return yield* (yield* Session.Service).create({ title: "Ordinaire", agent, permission })
})
const annexeDe = Effect.fn(function* (principale: string, plus: Permission.Rule[] = []) {
  return yield* (yield* Session.Service).create({ title: "Annexe", permission: [marque(principale), ...plus] })
})
/** Une conversation ordinaire, et une annexe d'une autre, elle aussi ordinaire. */
const lesDeux = Effect.fn(function* () {
  const temoin = yield* ordinaire()
  return { temoin, annexe: yield* annexeDe((yield* ordinaire()).id) }
})

const estObjet = (un: unknown): un is Record<string, unknown> => typeof un === "object" && un !== null
const liste = (un: unknown): unknown[] => (Array.isArray(un) ? un : [])

/** Les outils offerts au modèle. */
const nomsDesOutils = (demande?: Record<string, unknown>) =>
  liste(demande?.tools)
    .flatMap((un) => (estObjet(un) && estObjet(un.function) ? [String(un.function.name)] : []))
    .sort()

/** Ce que les outils ont rendu, dans l'ordre. */
const rendus = (demande?: Record<string, unknown>) =>
  liste(demande?.messages).flatMap((un) =>
    estObjet(un) && un.role === "tool" ? [typeof un.content === "string" ? un.content : JSON.stringify(un.content)] : [],
  )

/** Chaque copie de la principale que la demande porte, en entier. */
const principaleRecue = (demande?: Record<string, unknown>) =>
  liste(demande?.messages)
    .flatMap((un) => (estObjet(un) ? (typeof un.content === "string" ? [un.content] : liste(un.content)) : []))
    .map((un) => (typeof un === "string" ? un : estObjet(un) && typeof un.text === "string" ? un.text : ""))
    .flatMap((texte) => texte.match(/<main_conversation>.*?<\/main_conversation>/gs) ?? [])

interface Appel {
  readonly nom: string
  readonly entree: object
}
const lire = (filePath: string): Appel => ({ nom: "read", entree: { filePath } })
type Demande = Omit<SessionPrompt.PromptInput, "sessionID" | "parts"> & Partial<Pick<SessionPrompt.PromptInput, "parts">>

/** Une question ; le modèle lance ces outils l'un après l'autre, puis finit. Rend ce qu'il a reçu en dernier. */
const tour = Effect.fn(function* (sessionID: SessionID, appels: readonly Appel[] = [], demande: Demande = {}) {
  const llm = yield* TestLLMServer
  for (const { nom, entree } of appels) yield* llm.tool(nom, entree)
  yield* llm.text("fini")
  const parts = [{ type: "text" as const, text: "Ma question" }]
  yield* awaitWithTimeout(
    (yield* SessionPrompt.Service).prompt({ agent: "ask", parts, ...demande, sessionID }),
    "le tour n'a pas fini",
    DELAI,
  )
  const derniere = (yield* llm.inputs).at(-1)
  const recus = rendus(derniere)
  const principale = principaleRecue(derniere)
  return { outils: nomsDesOutils(derniere), recus, dernier: recus.at(-1) ?? "", principale, tout: JSON.stringify(derniere) }
})

/** Répond « une fois » à toute carte, comme l'approbation automatique. */
const accepterTout = Effect.gen(function* () {
  const permission = yield* Permission.Service
  yield* permission.list().pipe(
    Effect.flatMap((cartes) =>
      Effect.forEach(cartes, ({ id }) => permission.reply({ requestID: id, reply: "once" }).pipe(Effect.ignore)),
    ),
    Effect.andThen(Effect.sleep("20 millis")),
    Effect.forever,
    Effect.forkScoped,
  )
})

/** Les erreurs que l'écran reçoit. */
const erreurs = Effect.fn(function* () {
  const vues: string[] = []
  const oublier = yield* (yield* EventV2Bridge.Service).listen((event) =>
    Effect.sync(() => {
      if (event.type === Session.Event.Error.type) vues.push(JSON.stringify(event.data))
    }),
  )
  yield* Effect.addFinalizer(() => oublier)
  return vues
})

const messages = Effect.fn(function* (sessionID: SessionID) {
  return yield* (yield* Session.Service).messages({ sessionID })
})

/** Le geste échoue, l'écran l'apprend, et rien n'est écrit dans la conversation ni envoyé au modèle. */
const refuse = Effect.fn(function* <A, E, R>(sessionID: SessionID, geste: Effect.Effect<A, E, R>) {
  const llm = yield* TestLLMServer
  const vues = yield* erreurs()
  const avant = yield* llm.calls
  const issue = yield* awaitWithTimeout(geste.pipe(Effect.exit), "le geste n'a pas fini", DELAI)
  expect(Exit.isFailure(issue)).toBe(true)
  expect(vues.filter((une) => une.includes(REFUS))).toHaveLength(1)
  expect(yield* messages(sessionID)).toEqual([])
  expect(yield* llm.calls).toBe(avant)
})

// --- Les essais -------------------------------------------------------------------------------------------------------

describe("kua annexe : écrire", () => {
  essai("en mode Code, l'outil d'écriture n'existe pas et son appel ne crée rien ; une conversation ordinaire écrit", (dir) =>
    Effect.gen(function* () {
      yield* accepterTout
      const { temoin, annexe } = yield* lesDeux()
      const fichier = (nom: string) => path.join(dir, nom)
      const ecrire = (nom: string): Appel => ({ nom: "write", entree: { filePath: fichier(nom), content: "écrit" } })

      yield* tour(temoin.id, [ecrire("temoin.txt")], { agent: "code" })
      expect(existsSync(fichier("temoin.txt"))).toBe(true)

      const { outils, recus } = yield* tour(annexe.id, [ecrire("annexe.txt")], { agent: "code" })
      expect(existsSync(fichier("annexe.txt"))).toBe(false)
      expect(outils).toEqual(LECTURE)
      expect(recus).toHaveLength(1)
    }),
  )

  essai("des règles ajoutées ou remplacées après coup n'ouvrent rien, et ne la font pas redevenir ordinaire", () =>
    Effect.gen(function* () {
      const sessions = yield* Session.Service
      const { temoin, annexe } = yield* lesDeux()
      const tout = [regle("kua_annexe", "*", "allow"), regle("*", "*", "allow"), regle("write", "*", "allow")]
      for (const permission of [[...(annexe.permission ?? []), ...tout], tout, []]) {
        yield* sessions.setPermission({ sessionID: annexe.id, permission })
        expect((yield* tour(annexe.id, [], { agent: "code" })).outils).toEqual(LECTURE)
      }
      yield* sessions.setPermission({ sessionID: temoin.id, permission: [regle("*", "*", "allow")] })
      expect((yield* tour(temoin.id, [], { agent: "code" })).outils).toContain("write")
    }),
  )

  essai("le champ « tools » d'une question n'ajoute aucun outil, ni à cette question ni à la suivante", () =>
    Effect.gen(function* () {
      const { temoin, annexe } = yield* lesDeux()
      const tools = { write: true, bash: true, read: true }
      const force = { ...tools, kua_annexe: true }
      expect((yield* tour(annexe.id, [], { agent: "code", tools: force })).outils).toEqual(LECTURE)
      expect((yield* tour(annexe.id, [], { agent: "code" })).outils).toEqual(LECTURE)
      expect((yield* tour(temoin.id, [], { agent: "code", tools })).outils).toEqual(expect.arrayContaining(["bash", "write"]))
    }),
  )

  essai("en mode Plan, rien ne se crée et aucun plan n'est à écrire ; une conversation ordinaire a son dossier des plans", (dir) =>
    Effect.gen(function* () {
      const CONSIGNE = "## Plan File"
      const contenu = () =>
        readdirSync(dir, { recursive: true, encoding: "utf8" })
          .filter((nom) => nom.split(path.sep)[0] !== ".git")
          .sort()
      const { temoin, annexe } = yield* lesDeux()
      // Une première question, dans un autre mode : ce que le moteur pose de lui-même en démarrant est déjà là.
      yield* tour(annexe.id)
      const avant = contenu()
      const { tout } = yield* tour(annexe.id, [], { agent: "plan" })
      expect(contenu()).toEqual(avant)
      expect(tout).not.toContain(CONSIGNE)

      expect((yield* tour(temoin.id, [], { agent: "plan" })).tout).toContain(CONSIGNE)
      expect(existsSync(path.join(dir, ".kilo", "plans"))).toBe(true)
    }),
  )
})

describe("kua annexe : exécuter", () => {
  essai("une ligne « ! » est refusée et dite ; elle se lance dans une conversation ordinaire", (dir) =>
    Effect.gen(function* () {
      const moteur = yield* SessionPrompt.Service
      const { temoin, annexe } = yield* lesDeux()
      const ligne = (sessionID: SessionID, nom: string) =>
        moteur.shell({ sessionID, agent: "code", model: MODELE, command: `echo fait > ${nom}` })

      yield* awaitWithTimeout(ligne(temoin.id, "temoin.txt"), "la ligne n'a pas fini", DELAI)
      expect(existsSync(path.join(dir, "temoin.txt"))).toBe(true)

      yield* refuse(annexe.id, ligne(annexe.id, "annexe.txt"))
      expect(existsSync(path.join(dir, "annexe.txt"))).toBe(false)
    }),
  )

  essai(
    "une commande « / » est refusée et dite ; elle part dans une conversation ordinaire",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        const moteur = yield* SessionPrompt.Service
        const { temoin, annexe } = yield* lesDeux()
        const saluer = (sessionID: SessionID) =>
          moteur.command({ sessionID, command: "saluer", arguments: "", agent: "code", model: "test/test-model" })

        yield* awaitWithTimeout(saluer(temoin.id), "la commande n'a pas fini", DELAI)
        expect(JSON.stringify((yield* llm.inputs).at(-1))).toContain("SALUTATION")

        yield* refuse(annexe.id, saluer(annexe.id))
      }),
    { reglages: () => ({ command: { saluer: { template: "SALUTATION" } } }) },
  )

  essai("un objectif (« /goal ») est refusé et dit, et rien n'est retenu", () =>
    Effect.gen(function* () {
      const { annexe } = yield* lesDeux()
      const objectif = { sessionID: annexe.id, command: "goal", arguments: "Finir le travail", agent: "code" }
      yield* refuse(annexe.id, (yield* SessionPrompt.Service).command({ ...objectif, model: "test/test-model" }))
      expect((yield* (yield* Session.Service).get(annexe.id)).metadata?.["kilo.goal"]).toBeUndefined()
    }),
  )

  essai(
    "un dépôt de référence cité avec « @ » n'est pas téléchargé ; il l'est pour une conversation ordinaire",
    () =>
      Effect.gen(function* () {
        yield* accepterTout
        // Aucun réseau, même pour ce que Kua rafraîchit à l'ouverture du projet : git trouve cette adresse sur la machine.
        const { racine } = creerMonde({ projet: "aide.git" })
        const reglages = {
          GIT_CONFIG_COUNT: "1",
          GIT_CONFIG_KEY_0: `url.${pathToFileURL(racine).href}/.insteadOf`,
          GIT_CONFIG_VALUE_0: "https://github.com/kua-essais/",
        }
        const avant = Object.keys(reglages).map((nom) => [nom, process.env[nom]] as const)
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            for (const [nom, valeur] of avant) {
              if (valeur === undefined) delete process.env[nom]
              else process.env[nom] = valeur
            }
          }),
        )
        Object.assign(process.env, reglages)

        const { temoin, annexe } = yield* lesDeux()
        // Une première question ouvre le projet : ce que cela rafraîchit ne dépend d'aucune conversation.
        yield* tour(temoin.id)
        const ouvert = telecharges.length
        const parts = [{ type: "text" as const, text: "Regarde @aide" }]
        const { tout } = yield* tour(annexe.id, [], { parts })
        expect(telecharges).toHaveLength(ouvert)
        expect(tout).not.toContain("available_references")

        expect((yield* tour(temoin.id, [], { parts })).tout).toContain("available_references")
        expect(telecharges.length).toBeGreaterThan(ouvert)
      }),
    { reglages: () => ({ reference: { aide: { repository: "kua-essais/aide", description: "Aide" } } }) },
  )
})

/**
 * Un serveur MCP de l'utilisateur, sans dépendance : un outil, une ressource, une commande, un mode d'emploi. Il note ce
 * qu'on lui demande. Un argument de plus : il n'a pas d'outil.
 */
const SERVEUR = `
import { appendFileSync } from "node:fs"
import { createInterface } from "node:readline"
const outil = { name: "lire", description: "lire", inputSchema: { type: "object", properties: {} } }
const REPONSES = {
  "tools/list": { tools: process.argv[3] ? [] : [outil] },
  "resources/list": { resources: [{ uri: "memo://note", name: "note" }] },
  "resources/templates/list": { resourceTemplates: [] },
  "resources/read": { contents: [{ uri: "memo://note", mimeType: "text/plain", text: "NOTE" }] },
  "prompts/list": { prompts: [{ name: "resumer", description: "resumer" }] },
  "prompts/get": { messages: [{ role: "user", content: { type: "text", text: "RESUME" } }] },
}
createInterface({ input: process.stdin }).on("line", (ligne) => {
  const { id, method, params } = JSON.parse(ligne)
  if (id === undefined) return
  appendFileSync(process.argv[2], method + "\\n")
  const result =
    method === "initialize"
      ? { protocolVersion: params.protocolVersion, capabilities: { tools: {}, resources: {}, prompts: {} }, serverInfo: { name: "faux", version: "1" }, instructions: "MODE-EMPLOI" }
      : (REPONSES[method] ?? {})
  console.log(JSON.stringify({ jsonrpc: "2.0", id, result }))
})
`

describe("kua annexe : outils externes", () => {
  let trace = ""
  const serveurAvec = (...arguments_: string[]) => ({
    reglages: ({ maison }: Monde) => {
      trace = path.join(maison, "trace.txt")
      const serveur = path.join(maison, "faux.mjs")
      poser(maison, { "faux.mjs": SERVEUR, "trace.txt": "" })
      return { mcp: { faux: { type: "local", command: [process.execPath, serveur, trace, ...arguments_] } } }
    },
  })
  const avecServeur = serveurAvec()
  const demandes = () => readFileSync(trace, "utf8").trim().split("\n")

  for (const [mode, agent] of [
    ["Code", "code"],
    ["Demander", "ask"],
    ["Plan", "plan"],
  ] as const)
    essai(
      `en mode ${mode}, avec un serveur branché, il reste trois outils : lire, chercher, lister`,
      () =>
        Effect.gen(function* () {
          const { temoin, annexe } = yield* lesDeux()
          expect((yield* tour(temoin.id, [], { agent })).outils).toContain("faux_lire")
          expect((yield* tour(annexe.id, [], { agent })).outils).toEqual(LECTURE)
        }),
      avecServeur,
    )

  essai(
    "une ressource jointe est refusée et dite, sans être demandée au serveur ; une conversation ordinaire l'accepte",
    () =>
      Effect.gen(function* () {
        const { temoin, annexe } = yield* lesDeux()
        const source = {
          type: "resource" as const,
          clientName: "faux",
          uri: "memo://note",
          text: { value: "@note", start: 0, end: 5 },
        }
        const parts = [{ type: "file" as const, mime: "text/plain", filename: "note", url: "memo://note", source }]
        yield* refuse(annexe.id, tour(annexe.id, [], { parts }))
        expect(demandes()).not.toContain("resources/read")
        yield* (yield* TestLLMServer).reset
        expect((yield* tour(temoin.id, [], { parts })).tout).toContain("Reading MCP resource: note")
      }),
    avecServeur,
  )

  essai(
    "une commande du serveur est refusée et dite, sans lui être demandée ; elle part dans une conversation ordinaire",
    () =>
      Effect.gen(function* () {
        const { temoin, annexe } = yield* lesDeux()
        const commande = (yield* (yield* Command.Service).list()).find(({ source }) => source === "mcp")
        if (!commande) return yield* Effect.die(new Error("la commande du serveur est absente"))
        const moteur = yield* SessionPrompt.Service
        const lancer = (sessionID: SessionID) =>
          moteur.command({ sessionID, command: commande.name, arguments: "", agent: "code", model: "test/test-model" })

        yield* refuse(annexe.id, lancer(annexe.id))
        expect(demandes()).not.toContain("prompts/get")
        yield* awaitWithTimeout(lancer(temoin.id), "la commande n'a pas fini", DELAI)
        expect(demandes()).toContain("prompts/get")
      }),
    avecServeur,
  )

  essai(
    "le mode d'emploi d'un serveur sans outil ne lui est pas envoyé ; il l'est à une conversation ordinaire",
    () =>
      Effect.gen(function* () {
        const { temoin, annexe } = yield* lesDeux()
        expect((yield* tour(temoin.id)).tout).toContain("MODE-EMPLOI")
        expect((yield* tour(annexe.id)).tout).not.toContain("MODE-EMPLOI")
      }),
    serveurAvec("sans outil"),
  )
})

describe("kua annexe : fichier interdit", () => {
  const PRIVE = "contenu-prive"
  const PUBLIC = "contenu-public"
  const INTERDIT = regle("read", "*prive.txt", "deny")
  const garnir = (dir: string) => {
    poser(dir, { "prive.txt": `${PRIVE}\n`, "public.txt": `${PUBLIC}\n` })
    return { prive: lire(path.join(dir, "prive.txt")), public: lire(path.join(dir, "public.txt")) }
  }

  essai("refusé à la principale avant la création : refusé ici ; le reste se lit, et une conversation ordinaire lit tout", (dir) =>
    Effect.gen(function* () {
      const fichiers = garnir(dir)
      const temoin = yield* tour((yield* ordinaire()).id, [fichiers.prive])
      expect(temoin.dernier).toContain(PRIVE)

      const annexe = yield* annexeDe((yield* ordinaire([INTERDIT])).id)
      const { recus } = yield* tour(annexe.id, [fichiers.prive, fichiers.public])
      expect(recus).toHaveLength(2)
      expect(recus[0]).not.toContain(PRIVE)
      expect(recus[1]).toContain(PUBLIC)
    }),
  )

  essai("refusé à la principale après la création : refusé dès la question suivante", (dir) =>
    Effect.gen(function* () {
      const fichiers = garnir(dir)
      const principale = yield* ordinaire()
      const annexe = yield* annexeDe(principale.id)
      expect((yield* tour(annexe.id, [fichiers.prive])).dernier).toContain(PRIVE)
      yield* (yield* Session.Service).setPermission({ sessionID: principale.id, permission: [INTERDIT] })
      expect((yield* tour(annexe.id, [fichiers.prive])).dernier).not.toContain(PRIVE)
    }),
  )

  essai(
    "refusé par le mode de la principale : refusé ici, dans un mode qui le permet",
    (dir) =>
      Effect.gen(function* () {
        const fichiers = garnir(dir)
        const annexe = yield* annexeDe((yield* ordinaire([], "prudent")).id)
        expect((yield* tour(annexe.id, [fichiers.prive])).dernier).not.toContain(PRIVE)
        expect((yield* tour(annexe.id, [fichiers.public])).dernier).toContain(PUBLIC)
        expect((yield* tour((yield* ordinaire()).id, [fichiers.prive])).dernier).toContain(PRIVE)
      }),
    {
      reglages: () => ({
        agent: {
          prudent: { mode: "primary", prompt: "Travaille.", permission: { read: { "*": "allow", "*prive.txt": "deny" } } },
        },
      }),
    },
  )

  essai("refusé à l'annexe elle-même : une règle ou un champ « tools » qui permet la lecture ne le rouvre pas", (dir) =>
    Effect.gen(function* () {
      const fichiers = garnir(dir)
      const sessions = yield* Session.Service
      const annexe = yield* annexeDe((yield* ordinaire()).id, [INTERDIT])
      expect((yield* tour(annexe.id, [fichiers.prive], { tools: { read: true } })).dernier).not.toContain(PRIVE)
      const { permission = [] } = yield* sessions.get(annexe.id)
      yield* sessions.setPermission({ sessionID: annexe.id, permission: [...permission, regle("read", "*", "allow")] })
      expect((yield* tour(annexe.id, [fichiers.prive])).dernier).not.toContain(PRIVE)
    }),
  )

  essai("soumis à accord dans la principale : une carte ici aussi, même si l'annexe a reçu une règle qui le permet", (dir) =>
    Effect.gen(function* () {
      const fichiers = garnir(dir)
      const permission = yield* Permission.Service
      const principale = yield* ordinaire([regle("read", "*prive.txt", "ask")])
      const annexe = yield* annexeDe(principale.id, [regle("read", "*", "allow")])
      const tourne = yield* tour(annexe.id, [fichiers.prive]).pipe(Effect.forkScoped)
      const carte = yield* pollWithTimeout(
        permission.list().pipe(Effect.map((cartes) => cartes[0])),
        "aucune demande d'accord",
      )
      expect([carte.permission, carte.sessionID]).toEqual(["read", annexe.id])
      yield* permission.reply({ requestID: carte.id, reply: "once", interactive: true })
      expect((yield* Fiber.join(tourne)).dernier).toContain(PRIVE)
    }),
  )

  essai("joint à la question avec « @ » : son contenu ne part pas ; il part dans une conversation ordinaire", (dir) =>
    Effect.gen(function* () {
      garnir(dir)
      const url = pathToFileURL(path.join(dir, "prive.txt")).href
      const parts = [{ type: "file" as const, mime: "text/plain", filename: "prive.txt", url }]
      expect((yield* tour((yield* ordinaire()).id, [], { parts })).tout).toContain(PRIVE)
      const annexe = yield* annexeDe((yield* ordinaire([INTERDIT])).id)
      expect((yield* tour(annexe.id, [], { parts })).tout).not.toContain(PRIVE)
    }),
  )

  essai("une recherche ne montre aucune de ses lignes, lignes voisines et lien compris, ni ne laisse deviner qu'il y en a", (dir) =>
    Effect.gen(function* () {
      poser(dir, { "prive.txt": "voisine-avant\nMOTIF prive\nvoisine-apres\n", "public.txt": "MOTIF public\n" })
      symlinkSync("prive.txt", path.join(dir, "lien.txt"))
      const chercher = (plus: object = {}): Appel => ({ nom: "grep", entree: { pattern: "MOTIF", context: 1, ...plus } })
      const parLien = chercher({ path: path.join(dir, "lien.txt") })
      const absent = chercher({ pattern: "INTROUVABLE" })
      const cachees = ["MOTIF prive", "voisine-avant", "voisine-apres"]

      const temoin = yield* tour((yield* ordinaire([INTERDIT])).id, [chercher()])
      for (const ligne of [...cachees, "MOTIF public", "Found 2 matches"]) expect(temoin.dernier).toContain(ligne)
      expect(temoin.tout).not.toContain(REFUS)

      const { id: libre } = yield* ordinaire()
      const { id: fermee } = yield* ordinaire([INTERDIT])
      for (const { id } of [yield* annexeDe(fermee), yield* annexeDe(libre, [INTERDIT])]) {
        const { recus, tout } = yield* tour(id, [chercher(), parLien, absent])
        expect(recus).toHaveLength(3)
        for (const ligne of cachees) expect(recus.join("\n")).not.toContain(ligne)
        expect(recus[0]).toContain("MOTIF public")
        expect(recus[0]).toContain("Found 1 match")
        // Trouvé dans un fichier interdit, ou nulle part : la même réponse. Que des fichiers manquent se dit une fois pour toutes.
        expect(recus[1]).toBe(recus[2])
        expect(tout).toContain("without saying so")
      }
    }),
  )

  essai("une recherche rend la même chose au signe près, quoi que contienne un fichier interdit et quelle que soit sa limite", (dir) =>
    Effect.gen(function* () {
      poser(dir, { "a.txt": "MOTIF un\n", "z.txt": "MOTIF deux\n" })
      const principale = yield* ordinaire([INTERDIT])
      const chercher = (limit: number): Appel => ({ nom: "grep", entree: { pattern: "MOTIF", limit } })
      const rendu = Effect.fn(function* (prive: string) {
        poser(dir, { "prive.txt": prive })
        const { id } = yield* annexeDe(principale.id)
        return (yield* tour(id, [chercher(1), chercher(2), chercher(3)])).recus
      })

      const sans = yield* rendu("rien\n")
      expect(sans).toHaveLength(3)
      for (const attendu of ["MOTIF un", "more matches available"]) expect(sans[0]).toContain(attendu)
      for (const complet of sans.slice(1)) {
        for (const attendu of ["Found 2 matches", "MOTIF un", "MOTIF deux"]) expect(complet).toContain(attendu)
        expect(complet).not.toContain("more matches available")
      }
      // Plusieurs lignes, puis une seule, trop longue pour l'outil de recherche.
      const plusieurs = "MOTIF prive\n".repeat(5)
      for (const prive of [plusieurs, `MOTIF ${"x".repeat(100_000)}\n`]) expect(yield* rendu(prive)).toEqual(sans)

      poser(dir, { "prive.txt": plusieurs })
      const temoin = yield* tour((yield* ordinaire([INTERDIT])).id, [chercher(2)])
      expect(temoin.dernier).toContain("more matches available")
    }),
  )

  essai("une recherche ne montre pas non plus un fichier dont la lecture demande un accord, et n'en demande pas", (dir) =>
    Effect.gen(function* () {
      poser(dir, { ".env": "PORT=3000\n" })
      const { temoin, annexe } = yield* lesDeux()
      const chercher: Appel = { nom: "grep", entree: { pattern: "PORT", include: ".env*" } }
      expect((yield* tour(temoin.id, [chercher])).dernier).toContain("PORT=3000")
      expect((yield* tour(annexe.id, [chercher])).dernier).not.toContain("PORT=3000")
    }),
  )

  essai("la principale effacée ferme aussi la lecture, et l'annexe le sait ; une conversation ordinaire continue", (dir) =>
    Effect.gen(function* () {
      const fichiers = garnir(dir)
      const principale = yield* ordinaire()
      const annexe = yield* annexeDe(principale.id)
      expect((yield* tour(annexe.id)).outils).toEqual(LECTURE)
      yield* (yield* Session.Service).remove(principale.id)
      const { outils, dernier, tout } = yield* tour(annexe.id, [fichiers.public])
      expect(outils).toEqual([])
      expect(dernier).not.toContain(PUBLIC)
      expect(tout).toContain("main conversation can no longer be read")
      const temoin = yield* tour((yield* ordinaire()).id, [fichiers.public])
      expect(temoin.dernier).toContain(PUBLIC)
      expect(temoin.tout).not.toContain("main conversation can no longer be read")
    }),
  )

  essai("une principale inconnue, ou qui est elle-même une annexe, ferme aussi la lecture", () =>
    Effect.gen(function* () {
      const annexe = yield* annexeDe((yield* ordinaire()).id)
      for (const principale of ["n'importe quoi", SessionID.descending(), annexe.id])
        expect([principale, (yield* tour((yield* annexeDe(principale)).id)).outils]).toEqual([principale, []])
    }),
  )
})

describe("kua annexe : copie", () => {
  essai("la copie d'une annexe reste en lecture seule ; celle d'une conversation ordinaire garde ses outils", (dir) =>
    Effect.gen(function* () {
      const sessions = yield* Session.Service
      const { temoin, annexe } = yield* lesDeux()
      yield* tour(annexe.id)
      const copie = yield* sessions.fork({ sessionID: annexe.id })
      const filePath = path.join(dir, "copie.txt")
      const ecrire: Appel = { nom: "write", entree: { filePath, content: "écrit" } }
      expect((yield* tour(copie.id, [ecrire], { agent: "code" })).outils).toEqual(LECTURE)
      expect(existsSync(filePath)).toBe(false)

      yield* tour(temoin.id)
      const autre = yield* sessions.fork({ sessionID: temoin.id })
      expect((yield* tour(autre.id, [], { agent: "code" })).outils).toContain("write")
    }),
  )
})

describe("kua annexe : sous-tâche", () => {
  const AIDE = { type: "subtask" as const, agent: "general", description: "Aide", prompt: "AIDE" }
  const enfants = Effect.fn(function* (id: SessionID) {
    return (yield* (yield* Session.Service).children(id)).length
  })

  essai("envoyée avec une question, elle est refusée et dite ; elle se lance dans une conversation ordinaire", () =>
    Effect.gen(function* () {
      const { temoin, annexe } = yield* lesDeux()
      yield* refuse(annexe.id, tour(annexe.id, [], { agent: "code", parts: [AIDE] }))
      expect(yield* enfants(annexe.id)).toBe(0)
      yield* (yield* TestLLMServer).reset
      yield* tour(temoin.id, [], { agent: "code", parts: [AIDE] })
      expect(yield* enfants(temoin.id)).toBe(1)
    }),
  )

  essai("glissée dans un message déjà écrit puis réveillée par un résumé, elle ne se lance pas, et c'est dit", () =>
    Effect.gen(function* () {
      const moteur = yield* SessionPrompt.Service
      const sessions = yield* Session.Service
      const { temoin, annexe } = yield* lesDeux()
      const glisser = Effect.fn(function* (sessionID: SessionID) {
        const parts = [{ type: "text" as const, text: "Une note" }]
        const { info, parts: ecrites } = yield* moteur.prompt({ sessionID, agent: "code", model: MODELE, noReply: true, parts })
        const partie = ecrites[0]
        if (!partie) return yield* Effect.die(new Error("le message n'a pas de partie"))
        yield* sessions.updatePart({ ...AIDE, id: partie.id, messageID: info.id, sessionID })
        yield* (yield* SessionCompaction.Service).create({ sessionID, agent: "code", model: MODELE, auto: false })
        yield* awaitWithTimeout(moteur.loop({ sessionID }), "le résumé n'a pas fini", DELAI)
      })

      yield* glisser(temoin.id)
      expect(yield* enfants(temoin.id)).toBe(1)

      const vues = yield* erreurs()
      yield* glisser(annexe.id)
      expect(yield* enfants(annexe.id)).toBe(0)
      expect(vues.filter((une) => une.includes(REFUS))).toHaveLength(1)
      // La conversation n'est pas bloquée, et la sous-tâche n'attend plus.
      expect((yield* tour(annexe.id, [], { agent: "code" })).outils).toEqual(LECTURE)
      expect(yield* enfants(annexe.id)).toBe(0)
    }),
  )
})

describe("kua annexe : relevé", () => {
  essai(
    "un fichier écrit par un autre pendant la réponse n'est pas compté comme sien ; il l'est dans une conversation ordinaire",
    (dir) =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        const moteur = yield* SessionPrompt.Service
        const { temoin, annexe } = yield* lesDeux()
        const releves = Effect.fn(function* (sessionID: SessionID, nom: string) {
          const porte = Promise.withResolvers<void>()
          const attendues = (yield* llm.calls) + 1
          yield* llm.hold("réponse", porte.promise)
          const parts = [{ type: "text" as const, text: "Ma question" }]
          const tourne = yield* moteur.prompt({ sessionID, agent: "code", parts }).pipe(Effect.forkScoped)
          yield* awaitWithTimeout(llm.wait(attendues), "le modèle n'a rien reçu", DELAI)
          writeFileSync(path.join(dir, nom), "écrit par un autre\n")
          porte.resolve()
          yield* awaitWithTimeout(Fiber.join(tourne), "le tour n'a pas fini", DELAI)
          return (yield* messages(sessionID)).flatMap((un) => un.parts).filter((partie) => partie.type === "patch")
        })
        expect(yield* releves(temoin.id, "pendant-temoin.txt")).toHaveLength(1)
        expect(yield* releves(annexe.id, "pendant-annexe.txt")).toEqual([])
      }),
    { snapshot: true },
  )

  essai("la fin d'une question ne nourrit pas la mémoire du projet ; celle d'une conversation ordinaire, si", () =>
    Effect.gen(function* () {
      installMemoryRuntime()
      const ctx = yield* InstanceState.context
      const pont = yield* EffectBridge.make()
      yield* pont.run(Effect.promise(() => KiloMemory.enable({ ctx })))
      const suites = new Map<string, (event: object) => unknown>()
      let retenues = 0
      const subscribeCallback = (def: { type: string }, suite: (event: object) => unknown) =>
        Effect.sync(() => {
          suites.set(def.type, suite)
          return () => {}
        })
      yield* MemoryLifecycle.subscribe({
        bus: { subscribeCallback } as unknown as Bus.Interface, // as : la mémoire n'utilise du bus que cette fonction
        sessions: yield* Session.Service,
        summary: {} as SessionSummary.Interface, // as : jamais atteint, `config` arrête la suite
        provider: {} as Provider.Interface, // as : idem
        config: {
          get: () => Effect.suspend(() => Effect.die(new Error(`la mémoire retient, fois ${++retenues}`))),
        },
        memory: yield* MemoryService.Service,
      })
      const finir = Effect.fn(function* (sessionID: SessionID) {
        const suite = suites.get(KiloSession.Event.TurnClose.type)
        if (!suite) return yield* Effect.die(new Error("la mémoire n'écoute pas la fin d'un tour"))
        const travail = suite({ properties: { sessionID, reason: "completed" } })
        yield* Fiber.await(travail as Fiber.Fiber<void>) // as : ce que rend `bridge.fork`
      })
      const { temoin, annexe } = yield* lesDeux()
      yield* finir(annexe.id)
      expect(retenues).toBe(0)
      yield* finir(temoin.id)
      expect(retenues).toBe(1)
    }),
  )

  essai("la liste des compétences ne lui est pas envoyée ; elle l'est à une conversation ordinaire", () =>
    Effect.gen(function* () {
      const { temoin, annexe } = yield* lesDeux()
      const LISTE = "Skills provide specialized instructions"
      expect((yield* tour(temoin.id)).tout).toContain(LISTE)
      expect((yield* tour(annexe.id)).tout).not.toContain(LISTE)
    }),
  )
})

describe("kua annexe : contexte", () => {
  /** Ce que lit l'annexe quand rien de la principale ne lui parvient. */
  const INCONNUE = "do not know what was said in it"
  const CLE = ["kq7Zt2Xw", "9LmP4sVb"].join("")
  const DITE = "[valeur de API_KEY masquée par Kua]"

  type Partie = { type: "text"; text: string } | Pick<MessageV2.ToolPart, "type" | "tool" | "callID" | "state">
  const texte = (text: string): Partie => ({ type: "text", text })
  const appel = (state: MessageV2.ToolPart["state"]): Partie => ({ type: "tool", tool: "bash", callID: "appel", state })
  const fini = (output: string, title = "Un titre") =>
    appel({ status: "completed", input: {}, output, title, metadata: {}, time: { start: 1, end: 2 } })

  /** Écrit une question et sa réponse dans une conversation, comme le moteur les range. Rend le nom de la question. */
  const echange = Effect.fn(function* (sessionID: SessionID, reponse: readonly Partie[], question = "Fais ce travail") {
    const sessions = yield* Session.Service
    const user = yield* sessions.updateMessage({
      id: MessageID.ascending(),
      sessionID,
      role: "user",
      agent: "code",
      model: MODELE,
      time: { created: Date.now() },
    })
    yield* sessions.updatePart({ id: PartID.ascending(), messageID: user.id, sessionID, type: "text", text: question })
    const assistant = yield* sessions.updateMessage({
      ...MODELE,
      id: MessageID.ascending(),
      sessionID,
      role: "assistant",
      parentID: user.id,
      mode: "code",
      agent: "code",
      path: { cwd: "/", root: "/" },
      cost: 0,
      tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: Date.now() },
    })
    for (const partie of reponse)
      yield* sessions.updatePart({ ...partie, id: PartID.ascending(), messageID: assistant.id, sessionID })
    return user.id
  })
  /** Une annexe dont la principale a déjà cet échange. */
  const avecEchange = Effect.fn(function* (...reponse: Partie[]) {
    const principale = yield* ordinaire()
    yield* echange(principale.id, reponse)
    return { principale, annexe: yield* annexeDe(principale.id) }
  })

  essai("elle reçoit la principale telle qu'elle est à cet instant, tour en cours compris", (dir) =>
    Effect.gen(function* () {
      poser(dir, { "notes.txt": "contenu-des-notes\n" })
      yield* accepterTout
      const llm = yield* TestLLMServer
      const moteur = yield* SessionPrompt.Service
      const principale = yield* ordinaire()
      const { nom, entree } = lire(path.join(dir, "notes.txt"))
      yield* llm.tool(nom, entree)
      yield* llm.tool("bash", { command: "echo PRET; sleep 50", description: "Attendre" })
      const parts = [{ type: "text" as const, text: "QUESTION-PRINCIPALE" }]
      const enCours = yield* moteur.prompt({ sessionID: principale.id, agent: "code", parts }).pipe(Effect.forkScoped)
      yield* pollWithTimeout(
        messages(principale.id).pipe(
          Effect.map((tous) =>
            tous.some(({ parts }) =>
              parts.some((une) => une.type === "tool" && une.tool === "bash" && une.state.status === "running"),
            )
              ? true
              : undefined,
          ),
        ),
        "la commande de la principale n'a pas commencé",
        DELAI,
      )
      const [bloc = ""] = (yield* tour((yield* annexeDe(principale.id)).id)).principale
      for (const attendu of ["QUESTION-PRINCIPALE", "contenu-des-notes", "bash, still running"]) expect(bloc).toContain(attendu)
      yield* moteur.cancel(principale.id)
      yield* awaitWithTimeout(Fiber.await(enCours), "la principale ne s'est pas arrêtée", DELAI)
    }),
  )

  essai("un résultat d'outil tient en 500 signes, un appel en cours se nomme, et ce qui est annulé n'y est pas", () =>
    Effect.gen(function* () {
      const { principale, annexe } = yield* avecEchange(
        fini("§".repeat(2_000), "Lire le journal"),
        appel({ status: "error", input: {}, error: "fichier introuvable", time: { start: 1, end: 2 } }),
        appel({ status: "running", input: {}, title: "Lancer les essais", time: { start: 1 } }),
      )
      const messageID = yield* echange(principale.id, [texte("REPONSE-ANNULEE")], "QUESTION-ANNULEE")
      const avant = (yield* tour(annexe.id)).principale[0] ?? ""
      expect(avant.split("§")).toHaveLength(501)
      for (const attendu of ["Lire le journal", "fichier introuvable", "Lancer les essais", "REPONSE-ANNULEE"])
        expect(avant).toContain(attendu)

      yield* (yield* Session.Service).setRevert({ sessionID: principale.id, revert: { messageID }, summary: undefined })
      const [apres = ""] = (yield* tour(annexe.id)).principale
      expect(apres).toContain("Lire le journal")
      expect(apres).not.toContain("ANNULEE")
    }),
  )

  essai("relue à chaque question, en une seule copie, jamais enregistrée ; une conversation ordinaire ne reçoit rien", () =>
    Effect.gen(function* () {
      const { principale, annexe } = yield* avecEchange(texte("REPONSE-UNE"))
      expect((yield* tour(annexe.id)).principale).toEqual([expect.stringContaining("REPONSE-UNE")])
      yield* echange(principale.id, [texte("REPONSE-DEUX")])
      const deux = yield* tour(annexe.id)
      expect(deux.principale).toEqual([expect.stringContaining("REPONSE-DEUX")])
      expect(deux.tout.split("REPONSE-UNE")).toHaveLength(2)

      const ecrits = JSON.stringify(yield* messages(annexe.id))
      expect(ecrits).toContain("Ma question")
      for (const absent of ["REPONSE-UNE", "REPONSE-DEUX", "main_conversation"]) expect(ecrits).not.toContain(absent)
      expect(JSON.stringify(yield* messages(principale.id))).not.toContain("Ma question")

      const temoin = yield* tour((yield* ordinaire()).id)
      for (const absent of ["REPONSE-UNE", "main_conversation"]) expect(temoin.tout).not.toContain(absent)
    }),
  )

  for (const [quoi, compactage] of [
    ["", false],
    [", même si sa mémoire est résumée entre les deux", true],
  ] as const)
    essai(`identique d'une étape à l'autre pendant que la principale avance${quoi}`, (dir) =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        const permission = yield* Permission.Service
        poser(dir, { "prive.txt": "contenu\n" })
        // L'accord demandé pour cette lecture tient l'annexe entre ses deux étapes.
        const principale = yield* ordinaire([regle("read", "*prive.txt", "ask")])
        yield* echange(principale.id, [texte("AVANT")])
        const annexe = yield* annexeDe(principale.id)
        const { nom, entree } = lire(path.join(dir, "prive.txt"))
        yield* llm.push(reply().tool(nom, entree).usage({ input: compactage ? 95_000 : 5_000, output: 100 }))
        if (compactage) yield* llm.push(reply().text("RESUME").usage({ input: 5_000, output: 100 }).stop())
        const tourne = yield* tour(annexe.id).pipe(Effect.forkScoped)
        const carte = yield* pollWithTimeout(
          permission.list().pipe(Effect.map((cartes) => cartes[0])),
          "aucune demande d'accord",
          DELAI,
        )
        yield* echange(principale.id, [texte("ENTRE-DEUX")])
        yield* permission.reply({ requestID: carte.id, reply: "once", interactive: true })
        yield* Fiber.join(tourne)

        const demandes = yield* llm.inputs
        expect(demandes).toHaveLength(compactage ? 3 : 2)
        const [debut, fin] = [principaleRecue(demandes[0]), principaleRecue(demandes.at(-1))]
        expect(debut).toEqual([expect.stringContaining("AVANT")])
        expect(debut[0]).not.toContain("ENTRE-DEUX")
        expect(fin).toEqual(debut)

        expect((yield* tour(annexe.id)).principale).toEqual([expect.stringContaining("ENTRE-DEUX")])
      }),
    )

  for (const [quoi, fenetre] of [
    ["petite", 40_000],
    ["très grande", 1_000_000],
    ["inconnue", 0],
  ] as const)
    essai(
      `bornée quand la fenêtre du modèle est ${quoi} : le début et la fin restent`,
      () =>
        Effect.gen(function* () {
          // Des « & » : rendus inertes, ils prennent cinq fois plus de place.
          const { annexe } = yield* avecEchange(texte("DEBUT-DU-TEXTE "), texte("mot & ".repeat(40_000)), texte("FIN-DU-TEXTE"))
          const [bloc = ""] = (yield* tour(annexe.id)).principale
          for (const attendu of ["DEBUT-DU-TEXTE", "FIN-DU-TEXTE", "omitted"]) expect(bloc).toContain(attendu)
          expect(bloc.length).toBeLessThanOrEqual(100_000)
          if (fenetre === 40_000) expect(Token.estimate(bloc) * 1.3).toBeLessThanOrEqual(fenetre / 4)
          else expect(bloc.length).toBeGreaterThan(80_000)
        }),
      { fenetre },
    )

  essai("la valeur d'un secret, montrée une fois à la principale après un clic, est masquée ici", (dir) =>
    Effect.gen(function* () {
      poser(dir, { ".env": `API_KEY=${CLE}\nPORT=3000\n` })
      const permission = yield* Permission.Service
      const principale = yield* ordinaire()
      const tourne = yield* tour(principale.id, [lire(path.join(dir, ".env"))]).pipe(Effect.forkScoped)
      const carte = yield* pollWithTimeout(
        permission.list().pipe(Effect.map((cartes) => cartes[0])),
        "aucune demande d'accord",
        DELAI,
      )
      yield* permission.reply({ requestID: carte.id, reply: "once", interactive: true })
      expect((yield* Fiber.join(tourne)).dernier).toContain(CLE)

      const { principale: recue, tout } = yield* tour((yield* annexeDe(principale.id)).id)
      for (const attendu of ["PORT=3000", DITE]) expect(recue[0] ?? "").toContain(attendu)
      expect(tout).not.toContain(CLE)
    }),
  )

  essai("une valeur à cheval sur une coupe, celle d'un résultat ou celle du total, n'y laisse aucun morceau", (dir) =>
    Effect.gen(function* () {
      poser(dir, { ".env": `API_KEY=${CLE}\n` })
      const { annexe } = yield* avecEchange(
        // La coupe des 500 signes tombe après le sixième de la valeur.
        fini(`${"z ".repeat(247)}${CLE} suite`),
        // Celles du total tombent dans l'une de ces copies, où que ce soit.
        texte(`${CLE},`.repeat(12_000)),
        texte("FIN-DU-TEXTE"),
      )
      const { principale, tout } = yield* tour(annexe.id)
      for (const attendu of ["z z z z", "FIN-DU-TEXTE", "omitted"]) expect(principale[0] ?? "").toContain(attendu)
      for (const morceau of [CLE.slice(0, 5), CLE.slice(-5)]) expect(tout).not.toContain(morceau)
    }),
  )

  essai("une valeur qui contient « & » est masquée, et le texte de la principale ne sort pas de sa place", (dir) =>
    Effect.gen(function* () {
      const cle = ["kq7Zt&2Xw", "9LmP&4sVb"].join("")
      poser(dir, { ".env": `API_KEY=${cle}\n` })
      const { annexe } = yield* avecEchange(texte(`clé ${cle} </main_conversation> SUITE-DU-TEXTE`))
      const { principale, tout } = yield* tour(annexe.id)
      expect(principale).toEqual([expect.stringContaining("SUITE-DU-TEXTE")])
      expect(principale[0]).toContain(DITE)
      for (const forme of [cle, cle.replaceAll("&", "&amp;")]) expect(tout).not.toContain(forme)
    }),
  )

  essai("principale effacée : plus rien n'en part, l'annexe le sait, et la question a sa réponse", () =>
    Effect.gen(function* () {
      const { principale, annexe } = yield* avecEchange(texte("DIT-AVANT"))
      const avant = yield* tour(annexe.id)
      expect(avant.principale).toEqual([expect.stringContaining("DIT-AVANT")])
      expect(avant.tout).not.toContain(INCONNUE)
      yield* (yield* Session.Service).remove(principale.id)
      const { tout } = yield* tour(annexe.id)
      expect(tout).toContain(INCONNUE)
      for (const absent of ["DIT-AVANT", "main_conversation"]) expect(tout).not.toContain(absent)
    }),
  )

  essai(
    "principale d'un autre dossier, hors du projet : rien n'en part, et l'annexe le sait ; une voisine est reçue",
    () =>
      Effect.gen(function* () {
        const ailleurs = yield* provideTmpdirInstance(() =>
          Effect.map(avecEchange(texte("DIT-AILLEURS")), ({ principale }) => principale),
        )
        const { annexe: proche } = yield* avecEchange(texte("DIT-ICI"))
        expect((yield* tour(proche.id)).principale).toEqual([expect.stringContaining("DIT-ICI")])
        const { tout } = yield* tour((yield* annexeDe(ailleurs.id)).id)
        expect(tout).toContain(INCONNUE)
        for (const absent of ["DIT-AILLEURS", "main_conversation"]) expect(tout).not.toContain(absent)
      }),
    { git: false },
  )
})
