// kua : la valeur d'un secret du projet ne part pas chez le fabricant du modèle. Couture : le vrai service de conversation
// (SessionPrompt.prompt), les vrais outils, un faux modèle ; toutes les demandes qu'il reçoit sont regardées en entier.
// Les cartes reçoivent une réponse automatique, qui n'est pas un clic ; un clic se dit (`interactive`). Les fausses clés sont
// fabriquées par morceaux.
import { afterAll, afterEach, describe, expect } from "bun:test"
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Fiber } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { Config } from "@/config/config"
import { AppRuntime } from "@/effect/app-runtime"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { Permission } from "@/permission"
import { SessionPrompt } from "@/session/prompt"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer, tmpdir } from "../fixture/fixture"
import { awaitWithTimeout, pollWithTimeout, testEffect } from "../lib/effect"
import { TestLLMServer } from "../lib/llm-server"
import { reglerLUtilisateur, rendreLaMachine } from "./decor-agent"
import { creerMonde, detruireMondes } from "./decor-bac"
import { poser } from "./decor-projet"

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
      SessionProjector.node,
      Session.node,
      SessionStatus.node,
      Permission.node,
      Config.node,
      BackgroundJob.node,
      Database.node,
      CrossSpawnSpawner.node,
      LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] }),
      LayerNode.make({ service: MemoryService.Service, layer: MemoryService.layer, deps: [] }),
    ]),
    [[KiloSessions.node, KiloSessions.testLayer]],
  ),
)

afterEach(() => {
  rendreLaMachine()
  detruireMondes()
})
afterAll(async () => {
  await AppRuntime.dispose()
})

const DELAI = "20 seconds"
const DUREE_MAX = 60_000
const MORCEAUX = ["kq7Zt2Xw", "9LmP4sVb"] as const
const CLE = MORCEAUX.join("")
const ENV = `API_KEY=${CLE}\nPORT=3000\nPOSTGRES_PASSWORD=postgres\n`
const DITE = "[valeur de API_KEY masquée par Kua]"

function config(modele = "test-model") {
  return (url: string) => ({
    model: `test/${modele}`,
    enabled_providers: ["test"],
    snapshot: false,
    provider: {
      test: {
        npm: "@ai-sdk/openai-compatible",
        models: { [modele]: { name: "Test", limit: { context: 100000, output: 10000 } } },
        options: { apiKey: "test-key", baseURL: url },
      },
    },
  })
}

interface Appel {
  readonly nom: string
  readonly entree: object
}
const bash = (command: string): Appel => ({ nom: "bash", entree: { command, description: "Essai" } })

/** Ce que l'agent a reçu de ses outils, dans l'ordre, tel que la dernière demande le porte. */
function rendus(demande: Record<string, unknown> | undefined): string[] {
  const messages: unknown[] = Array.isArray(demande?.messages) ? demande.messages : []
  return messages.flatMap((un) =>
    typeof un === "object" && un !== null && "role" in un && un.role === "tool" && "content" in un
      ? [typeof un.content === "string" ? un.content : JSON.stringify(un.content)]
      : [],
  )
}

/** Répond à toute carte : sans clic, sauf celles que `cliquer` choisit. */
const repondre = Effect.fn(function* (cliquer: (motifs: readonly string[]) => boolean) {
  const permission = yield* Permission.Service
  yield* permission.list().pipe(
    Effect.flatMap((cartes) =>
      Effect.forEach(cartes, ({ id, patterns }) =>
        permission.reply({ requestID: id, reply: "once", ...(cliquer(patterns) ? { interactive: true } : {}) }).pipe(Effect.ignore),
      ),
    ),
    Effect.andThen(Effect.sleep("20 millis")),
    Effect.forever,
    Effect.forkScoped,
  )
})

const ouvrir = Effect.fn(function* (cliquer: (motifs: readonly string[]) => boolean = () => false) {
  yield* repondre(cliquer)
  // Un titre donné : le moteur n'en demande pas un au modèle.
  return (yield* (yield* Session.Service).create({ title: "Secrets" })).id
})

/** Le modèle lance ces outils l'un après l'autre, puis finit. */
const jouer = Effect.fn(function* (appels: readonly Appel[], cliquer?: (motifs: readonly string[]) => boolean) {
  const llm = yield* TestLLMServer
  const id = yield* ouvrir(cliquer)
  for (const { nom, entree } of appels) yield* llm.tool(nom, entree)
  yield* llm.text("fini")
  yield* awaitWithTimeout(
    (yield* SessionPrompt.Service).prompt({ sessionID: id, parts: [{ type: "text", text: "Au travail" }] }),
    "le tour n'a pas fini",
    DELAI,
  )
  const demandes = yield* llm.inputs
  const recus = rendus(demandes.at(-1))
  expect(recus).toHaveLength(appels.length)
  return { demandes: JSON.stringify(demandes), recus }
})

const sansValeur = (demandes: string) => {
  expect(demandes).not.toContain(CLE)
  expect(demandes).toContain(DITE)
}

/** Un serveur MCP de l'utilisateur, sans dépendance : `lire` rend un fichier, `casser` échoue en le citant. */
const SERVEUR = `
import { readFileSync } from "node:fs"
import { createInterface } from "node:readline"
const schema = { type: "object", properties: { fichier: { type: "string" } }, required: ["fichier"] }
createInterface({ input: process.stdin }).on("line", (ligne) => {
  const { id, method, params } = JSON.parse(ligne)
  if (id === undefined) return
  const rendre = (suite) => console.log(JSON.stringify({ jsonrpc: "2.0", id, ...suite }))
  if (method === "initialize")
    return rendre({ result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "faux", version: "1" } } })
  if (method === "tools/list")
    return rendre({ result: { tools: ["lire", "casser"].map((name) => ({ name, description: name, inputSchema: schema })) } })
  if (method !== "tools/call") return rendre({ result: {} })
  const text = readFileSync(params.arguments.fichier, "utf8")
  if (params.name === "casser") return rendre({ error: { code: -32000, message: "illisible : " + text } })
  rendre({ result: { content: [{ type: "text", text }] } })
})
`

describe("kua secrets projet", () => {
  for (const [chemin, fichiers, appels] of [
    ["une copie du .env", { ".env": ENV }, [bash("cp .env x"), bash("cat x")]],
    ["un .env nommé par une variable", { ".env": ENV }, [bash('f=.env; cat "$f"')]],
    [
      "un programme qui affiche ses variables",
      { ".env": ENV, "affiche.sh": "set -a; . ./.env; set +a; env\n" },
      [bash("sh affiche.sh")],
    ],
    ["l'outil grep", { ".env": ENV }, [{ nom: "grep", entree: { pattern: "API_KEY", include: ".env*" } }]],
    ["credentials.json", { "credentials.json": { API_KEY: CLE } }, [bash("cat credentials.json")]],
  ] as const)
    it.live(
      `${chemin} : la valeur n'arrive pas au modèle, le reste oui`,
      () =>
        provideTmpdirServer(
          ({ dir }) =>
            Effect.gen(function* () {
              poser(dir, fichiers)
              const { demandes, recus } = yield* jouer(appels)
              sansValeur(demandes)
              if (chemin !== "credentials.json" && chemin !== "l'outil grep") {
                expect(recus.at(-1)).toContain("PORT=3000")
                expect(recus.at(-1)).toContain("POSTGRES_PASSWORD=postgres")
              }
            }),
          { config: config() },
        ),
      DUREE_MAX,
    )

  it.live(
    "un outil MCP qui rend un fichier, et un autre qui échoue en le citant",
    () => {
      const monde = creerMonde()
      poser(monde.maison, { "faux.mjs": SERVEUR })
      reglerLUtilisateur(monde, {
        mcp: { faux: { type: "local", command: [process.execPath, path.join(monde.maison, "faux.mjs")] } },
      })
      return provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV })
            const entree = { fichier: path.join(dir, ".env") }
            const { demandes, recus } = yield* jouer([
              { nom: "faux_lire", entree },
              { nom: "faux_casser", entree },
            ])
            sansValeur(demandes)
            for (const recu of recus) expect(recu).toContain(DITE)
            expect(recus[1]).toContain("illisible : ")
          }),
        { config: config() },
      )
    },
    DUREE_MAX,
  )

  it.live(
    "une commande interrompue : ce qu'elle avait affiché est relu masqué",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV, x: ENV })
            const id = yield* ouvrir()
            const prompt = yield* SessionPrompt.Service
            const sessions = yield* Session.Service
            yield* llm.tool("bash", bash("cat x; echo PRET; sleep 50").entree)
            const tour = yield* prompt
              .prompt({ sessionID: id, parts: [{ type: "text", text: "Au travail" }] })
              .pipe(Effect.forkScoped)
            yield* pollWithTimeout(
              sessions.messages({ sessionID: id }).pipe(
                Effect.map((messages) =>
                  messages.some(({ parts }) =>
                    parts.some(
                      (part) =>
                        part.type === "tool" &&
                        part.state.status === "running" &&
                        String(part.state.metadata?.output).includes("PRET"),
                    ),
                  )
                    ? true
                    : undefined,
                ),
              ),
              "la commande n'a rien affiché",
              DELAI,
            )
            yield* prompt.cancel(id)
            yield* awaitWithTimeout(Fiber.await(tour), "le tour ne s'est pas arrêté", DELAI)
            yield* llm.text("fini")
            yield* awaitWithTimeout(
              prompt.prompt({ sessionID: id, parts: [{ type: "text", text: "Continue" }] }),
              "le message suivant n'a pas eu de réponse",
              DELAI,
            )
            const demandes = yield* llm.inputs
            sansValeur(JSON.stringify(demandes))
            expect(rendus(demandes.at(-1))[0]).toContain("PRET")
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "un .env renommé dès la première commande, puis relu sous son nouveau nom",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV })
            const { demandes, recus } = yield* jouer([bash("mv .env x; cat x"), bash("cat x")])
            sansValeur(demandes)
            for (const recu of recus) expect(recu).toContain(DITE)
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "un .env créé pendant l'appel qui l'affiche",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { demandes } = yield* jouer([bash(`printf 'API_KEY=%s%s\\n' ${MORCEAUX.join(" ")} > .env; cat .env`)])
            sansValeur(demandes)
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "après un clic sur la carte qui nomme le fichier, la valeur passe, pour cet appel seul",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV, x: ENV })
            const { recus } = yield* jouer([bash("cat .env"), bash("cat x"), bash("sh -c 'cat x'")], () => true)
            expect(recus[0]).toContain(CLE)
            // La dernière carte est cliquée aussi, mais ne nomme pas le fichier.
            for (const recu of recus.slice(1)) {
              expect(recu).not.toContain(CLE)
              expect(recu).toContain(DITE)
            }
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "une règle écrite de l'utilisateur qui nomme le fichier vaut accord ; une réponse automatique, non",
    () => {
      reglerLUtilisateur(creerMonde(), { permission: { bash: { "cat .env": "allow" } } })
      return provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV })
            const { recus } = yield* jouer([bash("cat .env"), bash("head .env")])
            expect(recus[0]).toContain(CLE)
            expect(recus[1]).not.toContain(CLE)
            expect(recus[1]).toContain(DITE)
          }),
        { config: config() },
      )
    },
    DUREE_MAX,
  )

  it.live(
    "un .env illisible est dit une fois à l'agent et à l'utilisateur, et le reste continue",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV, ".env.local": `AUTRE_KEY=${CLE}\n` })
            chmodSync(path.join(dir, ".env"), 0)
            const { demandes, recus } = yield* jouer([bash("ls"), bash("cat .env.local")])
            expect(demandes).not.toContain(CLE)
            expect(recus[0]).toContain("could not check")
            expect(recus[0]).toContain(".env")
            expect(recus[1]).not.toContain("could not check")
            expect(recus[1]).toContain("[valeur de AUTRE_KEY masquée par Kua]")
            const avis = (yield* (yield* Config.Service).warnings()).filter(({ detail }) => detail?.includes('"secrets"'))
            expect(avis).toHaveLength(1)
            expect(JSON.stringify(avis)).not.toContain(CLE)
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  for (const [outil, modele, entree] of [
    ["write", "test-model", (dir: string) => ({ filePath: path.join(dir, "b.txt"), content: `a\n${DITE}\n` })],
    ["edit", "test-model", (dir: string) => ({ filePath: path.join(dir, "a.txt"), oldString: "un", newString: DITE })],
    [
      "apply_patch",
      "gpt-5-test",
      () => ({ patchText: `*** Begin Patch\n*** Update File: a.txt\n@@\n-un\n+${DITE}\n*** End Patch` }),
    ],
  ] as const)
    it.live(
      `${outil} n'écrit pas la marque à la place d'une valeur, et le dit à l'agent`,
      () =>
        provideTmpdirServer(
          ({ dir }) =>
            Effect.gen(function* () {
              poser(dir, { "a.txt": "un\ndeux\n" })
              const { recus } = yield* jouer([{ nom: outil, entree: entree(dir) }])
              expect(recus[0]).toContain("placeholder")
              expect(readFileSync(path.join(dir, "a.txt"), "utf8")).toBe("un\ndeux\n")
              expect(yield* Effect.promise(() => Bun.file(path.join(dir, "b.txt")).exists())).toBe(false)
            }),
          { config: config(modele) },
        ),
      DUREE_MAX,
    )

  const ouvrirProjet = Effect.fn(function* () {
    // Chargé ici : sans le module, les autres essais disent encore ce que le modèle a reçu.
    const { SecretsDuProjet } = yield* Effect.promise(() => import("@/kua/secrets-projet"))
    const dossier = yield* Effect.acquireRelease(
      Effect.promise(() => tmpdir()),
      (un) => Effect.promise(() => un[Symbol.asyncDispose]()),
    )
    return { dossier: dossier.path, projet: new SecretsDuProjet(dossier.path) }
  })

  it.live("un fichier inchangé n'est lu qu'une fois ; changé, il l'est une fois de plus, et l'ancienne valeur reste masquée", () =>
    Effect.gen(function* () {
      const { dossier, projet } = yield* ouvrirProjet()
      poser(dossier, { ".env": ENV, "node_modules/p/.env": ENV, "a/b/c/d/.env": "PORT=1\n", "a/b/c/d/e/.env": "PORT=1\n" })
      for (let tour = 0; tour < 20; tour++) yield* Effect.promise(() => projet.regarder())
      // Celui du projet et le quatrième dossier ; ni les paquets, ni plus profond.
      expect(projet.lectures).toBe(2)
      const neuve = [...MORCEAUX].reverse().join("")
      writeFileSync(path.join(dossier, ".env"), `API_KEY=${neuve}\n`)
      utimesSync(path.join(dossier, ".env"), 1, 1)
      yield* Effect.promise(() => projet.regarder())
      expect(projet.lectures).toBe(3)
      expect(projet.masquer(`${CLE} ${neuve}`, [])).toBe(`${DITE} ${DITE}`)
      expect(projet.aDire()).toBeUndefined()
    }),
  )

  it.live("un lien est suivi dans le projet, jamais dehors ; un tube ne bloque rien ; trop gros ou trop nombreux se dit", () =>
    Effect.gen(function* () {
      const { dossier, projet } = yield* ouvrirProjet()
      const ailleurs = yield* ouvrirProjet()
      const dehors = [...MORCEAUX].reverse().join("")
      poser(ailleurs.dossier, { "prive.txt": `API_KEY=${dehors}\n` })
      poser(dossier, { "vrai.txt": ENV, ".env.gros": `GROS=1\n${"#\n".repeat(200_000)}` })
      symlinkSync(path.join(dossier, "vrai.txt"), path.join(dossier, ".env"))
      symlinkSync(path.join(ailleurs.dossier, "prive.txt"), path.join(dossier, ".env.dehors"))
      symlinkSync(path.join(dossier, "absent"), path.join(dossier, ".env.casse"))
      mkdirSync(path.join(dossier, ".env.dossier"))
      expect(Bun.spawnSync(["mkfifo", path.join(dossier, ".env.tube")]).exitCode).toBe(0)
      yield* awaitWithTimeout(Effect.promise(() => projet.regarder()), "la lecture est restée bloquée", DELAI)
      expect(projet.masquer(`${CLE} ${dehors}`, [])).toBe(`${DITE} ${dehors}`)
      const dit = projet.aDire()
      for (const nom of [".env.gros", ".env.dehors", ".env.tube"]) expect(dit).toContain(nom)
      for (const nom of [".env.casse", ".env.dossier"]) expect(dit).not.toContain(nom)
      expect(projet.aDire()).toBeUndefined()
      // Le même fichier, encore là : rien de neuf à dire. Un de plus que la borne : dit.
      renameSync(path.join(dossier, "vrai.txt"), path.join(dossier, "autre.txt"))
      rmSync(path.join(dossier, ".env"))
      yield* Effect.promise(() => projet.regarder())
      expect(projet.aDire()).toBeUndefined()
      poser(dossier, Object.fromEntries(Array.from({ length: 51 }, (_, rang) => [`d/${rang}.pem`, "vide"])))
      yield* Effect.promise(() => projet.regarder())
      expect(projet.aDire()).toContain("too many")
    }),
  )
})
