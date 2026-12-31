// kua : la valeur d'un secret du projet ne part pas chez le fabricant du modèle. Couture : le vrai service de conversation
// (SessionPrompt.prompt), les vrais outils, un faux modèle ; toutes les demandes qu'il reçoit sont regardées en entier.
// Les cartes reçoivent une réponse automatique, qui n'est pas un clic ; un clic se dit (`interactive`). Les fausses clés sont
// fabriquées par morceaux.
import { afterAll, afterEach, describe, expect, spyOn } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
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
import { CommitMessageRuntime, generateCommitMessage } from "@/kilocode/commit-message/generate"
import { SessionResume } from "@/kilocode/session-resume"
import { SessionResumeImport } from "@/kilocode/session-resume/import"
import { SessionTranscript } from "@/kilocode/session/transcript"
import { attester, marquer } from "@/kua/sans-carte"
import { Permission } from "@/permission"
import { Server } from "@/server/server"
import { SessionPrompt } from "@/session/prompt"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { disposeAllInstances, provideTmpdirServer, tmpdir } from "../fixture/fixture"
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
const MORCEAUX = ["kq7Zt2Xw", "9LmP4sVb"] as const
const CLE = MORCEAUX.join("")
const ENV = `API_KEY=${CLE}\nPORT=3000\nPOSTGRES_PASSWORD=postgres\n`
const DITE = "[valeur de API_KEY masquée par Kua]"
/** Une autre valeur, sans morceau commun avec la première. */
const AUTRE = ["Wx3Rf8Ny", "5TgB1qHs"].join("")

function config(modele = "test-model", plus: { command?: Record<string, { template: string }> } = {}) {
  return (url: string) => ({
    ...plus,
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

/** Le modèle lance ces outils l'un après l'autre, puis finit. `fins` : une de plus pour chaque agent secondaire. */
const jouer = Effect.fn(function* (
  appels: readonly Appel[],
  cliquer?: (motifs: readonly string[]) => boolean,
  fins: readonly string[] = ["fini"],
) {
  const llm = yield* TestLLMServer
  const id = yield* ouvrir(cliquer)
  for (const { nom, entree } of appels) yield* llm.tool(nom, entree)
  for (const fin of fins) yield* llm.text(fin)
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

/** L'utilisateur écrit dans une conversation neuve, par la route que prend l'application ; rend ce que le modèle a reçu. */
const ecrire = Effect.fn(function* (dir: string, route: "message" | "command", corps: object) {
  const llm = yield* TestLLMServer
  const envoyer = (chemin: string, contenu: object) =>
    Effect.promise(async () => {
      const reponse = await Server.Default().app.request(chemin, {
        method: "POST",
        headers: { "x-kilo-directory": dir, "content-type": "application/json" },
        body: JSON.stringify(contenu),
      })
      const texte = await reponse.text()
      if (reponse.status !== 200) throw new Error(`${chemin} : ${reponse.status} ${texte}`)
      return JSON.parse(texte) as { id: string } // as : contrat de la route
    })
  yield* llm.text("fini")
  const { id } = yield* envoyer("/session", { title: "Secrets" })
  yield* awaitWithTimeout(envoyer(`/session/${id}/${route}`, corps), "le tour n'a pas fini", DELAI)
  return JSON.stringify(yield* llm.inputs)
})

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

describe("kua secrets : conversation citée", () => {
  /** Où tombe la première coupe d'un long texte : au tiers des 100 000 signes gardés. */
  const COUPE = 33_333
  const AVEC_ET = ["kq7Zt&2Xw", "9LmP&4sVb"].join("")

  interface Cas {
    readonly cle?: string
    readonly titre?: string
    /** `depart` : la place du premier signe de ce texte dans la conversation mise en forme. */
    readonly texte: (depart: number) => string
  }
  const cas: readonly (readonly [string, Cas])[] = [
    ["la valeur entière", { texte: () => `la clé est ${CLE}, voilà` }],
    [
      "la valeur à cheval sur la coupe d'un long texte",
      { texte: (depart) => `${"a ".repeat(COUPE).slice(0, COUPE - depart - 5)}${CLE}${" b".repeat(50_000)}` },
    ],
    ["une valeur qui contient « & »", { cle: AVEC_ET, texte: () => `la clé est ${AVEC_ET}, voilà` }],
    ["la valeur dans le titre", { titre: `Avec ${CLE}`, texte: () => "rien de secret" }],
  ]
  for (const [quoi, { cle = CLE, titre = "Ancienne", texte }] of cas)
    it.live(
      `${quoi} n'arrive pas au modèle, le reste oui`,
      () =>
        provideTmpdirServer(
          ({ dir, llm }) =>
            Effect.gen(function* () {
              poser(dir, { ".env": `API_KEY=${cle}\n` })
              const moteur = yield* SessionPrompt.Service
              const sessions = yield* Session.Service
              const citee = yield* sessions.create({ title: titre })
              const parts = [{ type: "text" as const, text: "DEPART" }]
              const ecrite = yield* moteur.prompt({ sessionID: citee.id, noReply: true, parts })
              const partie = ecrite.parts[0]
              if (partie?.type !== "text") return yield* Effect.die(new Error("le message n'a pas de texte"))
              const depart = SessionTranscript.format(citee, [ecrite]).indexOf("DEPART")
              yield* sessions.updatePart({ ...partie, text: `${texte(depart)} SUITE-DU-TEXTE` })

              yield* llm.text("fini")
              const { id } = yield* sessions.create({ title: "Secrets" })
              const url = SessionTranscript.url(citee.id)
              const question = [
                { type: "text" as const, text: "Résume-la" },
                { type: "file" as const, mime: "text/plain", filename: "ancienne.md", url },
              ]
              yield* awaitWithTimeout(
                // Comme la route de l'application : c'est l'utilisateur qui cite.
                moteur.prompt({ sessionID: id, parts: question }, "utilisateur"),
                "le tour n'a pas fini",
                DELAI,
              )
              const envoi = JSON.stringify(yield* llm.inputs)
              expect(envoi).toContain("SUITE-DU-TEXTE")
              for (const forme of [cle, cle.replaceAll("&", "&amp;"), cle.slice(0, 5)]) expect(envoi).not.toContain(forme)
              // Le début seulement : la coupe peut tomber dans la marque.
              expect(envoi).toContain(DITE.slice(0, 5))
            }),
          { config: config() },
        ),
      DUREE_MAX,
    )
})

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

  for (const [quoi, fichiers, commande] of [
    ["ce qu'elle avait affiché", { ".env": ENV, x: ENV }, "cat x"],
    ["un secret né pendant l'appel", {}, `printf 'API_KEY=%s%s\\n' ${MORCEAUX.join(" ")} > .env; cat .env`],
  ] as const)
    it.live(
      `une commande interrompue : ${quoi} est relu masqué`,
      () =>
        provideTmpdirServer(
          ({ dir, llm }) =>
            Effect.gen(function* () {
              poser(dir, fichiers)
              const id = yield* ouvrir()
              const prompt = yield* SessionPrompt.Service
              const sessions = yield* Session.Service
              yield* llm.tool("bash", bash(`${commande}; echo PRET; sleep 50`).entree)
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

  for (const [outil, quoi, modele, entree] of [
    ["write", "n'écrit pas la marque à la place d'une valeur", "test-model", (dir: string) => ({ filePath: path.join(dir, "b.txt"), content: `a\n${DITE}\n` })],
    [
      "edit",
      "n'écrit pas la marque à la place d'une valeur",
      "test-model",
      (dir: string) => ({ filePath: path.join(dir, "a.txt"), oldString: "un", newString: DITE }),
    ],
    [
      "edit",
      "ne cherche pas la marque dans le fichier",
      "test-model",
      (dir: string) => ({ filePath: path.join(dir, "a.txt"), oldString: `un ${DITE}`, newString: "trois" }),
    ],
    [
      "apply_patch",
      "n'écrit pas la marque à la place d'une valeur",
      "gpt-5-test",
      () => ({ patchText: `*** Begin Patch\n*** Update File: a.txt\n@@\n-un\n+${DITE}\n*** End Patch` }),
    ],
  ] as const)
    it.live(
      `${outil} ${quoi}, et le dit à l'agent`,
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

  // --- Ce qui entre par un message ------------------------------------------------------------------------------------

  it.live(
    "un fichier nommé par un agent dans la consigne d'un autre arrive masqué",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { "credentials.json": { API_KEY: CLE } })
            // Une consigne peut citer une marque : elle part quand même.
            const prompt = "Résume @credentials.json sans [valeur de CITEE masquée par Kua]"
            const { demandes } = yield* jouer(
              [{ nom: "task", entree: { description: "Résumer", prompt, subagent_type: "general" } }],
              undefined,
              ["resume de l'agent secondaire", "fini"],
            )
            sansValeur(demandes)
            expect(demandes).toContain("CITEE")
            expect(demandes).toContain("resume de l'agent secondaire")
          }),
        { git: true, config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "le même fichier joint par l'utilisateur arrive en clair",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { "credentials.json": { API_KEY: CLE } })
            const url = pathToFileURL(path.join(dir, "credentials.json")).href
            const demandes = yield* ecrire(dir, "message", {
              parts: [
                { type: "text", text: "Résume @credentials.json" },
                { type: "file", mime: "text/plain", filename: "credentials.json", url },
              ],
            })
            expect(demandes).toContain(CLE)
          }),
        { git: true, config: config() },
      ),
    DUREE_MAX,
  )

  const LIGNE_QUI_AFFICHE = "Relis.\n!`cat .env`"
  for (const [quoi, template, args, enClair] of [
    ["ses lignes et ses fichiers arrivent masqués", `${LIGNE_QUI_AFFICHE}\n@credentials.json`, "", false],
    ["le fichier que l'utilisateur ajoute arrive en clair, pas ses lignes", LIGNE_QUI_AFFICHE, "@credentials.json", true],
  ] as const)
    it.live(
      `une commande « / » : ${quoi}`,
      () =>
        provideTmpdirServer(
          ({ dir }) =>
            Effect.gen(function* () {
              poser(dir, { ".env": ENV, "credentials.json": { API_KEY: AUTRE } })
              const demandes = yield* ecrire(dir, "command", { command: "relire", arguments: args })
              sansValeur(demandes)
              expect(demandes).toContain("PORT=3000")
              expect(demandes).toContain("credentials.json")
              expect(demandes.includes(AUTRE)).toBe(enClair)
            }),
          { git: true, config: config("test-model", { command: { relire: { template } } }) },
        ),
      DUREE_MAX,
    )

  // --- L'accord -------------------------------------------------------------------------------------------------------

  it.live(
    "un clic vaut pour le fichier que la commande nomme, pas pour un autre du même nom",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV, "demo/.env": `API_KEY=${AUTRE}\n`, "affiche.sh": "cat .env\n" })
            const { recus } = yield* jouer(
              [
                bash("cat demo/.env; sh affiche.sh"),
                { nom: "bash", entree: { ...bash("cat .env").entree, workdir: path.join(dir, "demo") } },
                // Deux fichiers possibles : rien n'est libéré.
                bash("cd demo && cat .env"),
              ],
              () => true,
            )
            for (const recu of recus) expect(recu).not.toContain(CLE)
            expect(recus.map((recu) => recu.includes(AUTRE))).toEqual([true, true, false])
            expect(recus[0]).toContain(DITE)
            expect(recus[2]).toContain(DITE)
          }),
        { git: true, config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "une règle écrite qui nomme le fichier vaut sur une ligne à plusieurs commandes",
    () => {
      reglerLUtilisateur(creerMonde(), { permission: { bash: { ls: "allow", "cat .env": "allow" } } })
      return provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV, x: ENV })
            const { recus } = yield* jouer([bash("cat .env && ls"), bash("ls && cat x")])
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
    "… et quand une autre commande de la ligne part sans carte",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { "credentials.json": { API_KEY: CLE } })
            const { noterLAccord, ouvrirLaPorte } = yield* Effect.promise(() => import("@/kua/secrets-projet"))
            const { id } = yield* (yield* Session.Service).create({ title: "Secrets" })
            const command = "npm test && cat credentials.json"
            const commandes = [
              { mots: ["npm", "test"], motifs: ["npm test"] },
              { mots: ["cat", "credentials.json"], motifs: ["cat credentials.json"] },
            ]
            // Le bac fermé n'existe que sur Mac : l'essai atteste la ligne comme l'outil le ferait.
            const demande = attester(
              { permission: "bash", patterns: commandes.flatMap(({ motifs }) => motifs), always: [], metadata: {}, ligne: command },
              { texte: command, commandes, perdus: [] },
            )
            const regles: Permission.Rule[] = []
            const issue = yield* awaitWithTimeout(
              (yield* Permission.Service).ask({
                ...demande,
                sessionID: id,
                regles,
                ruleset: [
                  ...marquer([{ permission: "bash", pattern: "*", action: "ask" }]),
                  { permission: "bash", pattern: "cat credentials.json", action: "allow" },
                ],
              }),
              "une carte est apparue",
              DELAI,
            )
            expect(issue.sansCarte).toBe(true)
            const porte = yield* ouvrirLaPorte("message-essai")
            noterLAccord({ messageID: "message-essai", callID: "nomme" }, demande, issue, regles, { command })
            expect(yield* porte.finir("bash", "nomme", CLE)).toBe(CLE)
            expect(yield* porte.finir("bash", "autre", CLE)).toBe(DITE)
          }),
        { git: true, config: config() },
      ),
    DUREE_MAX,
  )

  // --- La marque dans un appel ----------------------------------------------------------------------------------------

  it.live(
    "une commande qui contient la marque est refusée sans carte, et le fichier reste intact",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV })
            const cartes: (readonly string[])[] = []
            const { recus } = yield* jouer([bash(`cat > .env <<'EOF'\nAPI_KEY=${DITE}\nPORT=4000\nEOF`)], (motifs) => {
              cartes.push(motifs)
              return true
            })
            expect(recus[0]).toContain("placeholder")
            expect(cartes).toEqual([])
            expect(readFileSync(path.join(dir, ".env"), "utf8")).toBe(ENV)
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "un outil MCP dont l'appel contient la marque est refusé, et ne reçoit rien",
    () => {
      const monde = creerMonde()
      const trace = path.join(monde.maison, "trace.txt")
      poser(monde.maison, {
        "faux.mjs": SERVEUR.replace("const text =", `appendFileSync(${JSON.stringify(trace)}, "recu"); const text =`).replace(
          "import { readFileSync }",
          "import { appendFileSync, readFileSync }",
        ),
        "a.txt": "bonjour",
      })
      reglerLUtilisateur(monde, {
        mcp: { faux: { type: "local", command: [process.execPath, path.join(monde.maison, "faux.mjs")] } },
      })
      return provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { recus } = yield* jouer([
              { nom: "faux_lire", entree: { fichier: DITE } },
              { nom: "faux_lire", entree: { fichier: path.join(monde.maison, "a.txt") } },
            ])
            expect(recus[0]).toContain("placeholder")
            expect(recus[1]).toContain("bonjour")
            expect(readFileSync(trace, "utf8")).toBe("recu")
          }),
        { config: config() },
      )
    },
    DUREE_MAX,
  )

  it.live(
    "une conversation importée d'un autre outil : la valeur n'arrive pas au modèle, le reste oui",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV })
            const ligne = (role: "user" | "assistant", content: object[]) =>
              JSON.stringify({ type: role, version: "2.42.0", isSidechain: false, message: { role, content } })
            const transcript = SessionResume.parseLines(
              [
                ligne("user", [{ type: "text", text: "Lis mes réglages" }]),
                ligne("assistant", [{ type: "tool_use", id: "un", name: "bash", input: { command: `echo ${CLE}` } }]),
                ligne("user", [{ type: "tool_result", tool_use_id: "un", content: ENV }]),
                ligne("assistant", [{ type: "text", text: `La clé est ${CLE}.` }]),
              ].join("\n"),
            )
            const id = yield* ouvrir()
            yield* SessionResumeImport.write({
              sessionID: id,
              transcript,
              agent: "code",
              providerID: "test",
              modelID: "test-model",
              directory: dir,
              worktree: dir,
            })
            yield* llm.text("fini")
            yield* awaitWithTimeout(
              (yield* SessionPrompt.Service).prompt({ sessionID: id, parts: [{ type: "text", text: "Continue" }] }),
              "le tour n'a pas fini",
              DELAI,
            )
            const demandes = JSON.stringify(yield* llm.inputs)
            sansValeur(demandes)
            for (const reste of ["Lis mes réglages", "PORT=3000", "La clé est "]) expect(demandes).toContain(reste)
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  it.live(
    "le projet rechargé : une valeur déjà vue reste masquée",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV })
            yield* ecrire(dir, "message", { parts: [{ type: "text", text: "Bonjour" }] })
            renameSync(path.join(dir, ".env"), path.join(dir, "x"))
            const recharge = yield* Effect.promise(async () =>
              Server.Default().app.request("/instance/dispose", { method: "POST", headers: { "x-kilo-directory": dir } }),
            )
            expect(recharge.status).toBe(200)
            yield* llm.tool("read", { filePath: path.join(dir, "x") })
            const demandes = yield* ecrire(dir, "message", { parts: [{ type: "text", text: "Relis" }] })
            sansValeur(demandes)
            expect(demandes).toContain("PORT=3000")
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  // --- Quand on lit ---------------------------------------------------------------------------------------------------

  it.live(
    "après un outil qui ne fait que lire, les dossiers ne sont pas parcourus de nouveau",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            poser(dir, { ".env": ENV, "a.txt": "un\n" })
            const { SecretsDuProjet } = yield* Effect.promise(() => import("@/kua/secrets-projet"))
            const regards = yield* Effect.acquireRelease(
              Effect.sync(() => spyOn(SecretsDuProjet.prototype, "regarder")),
              (espion) => Effect.sync(() => espion.mockRestore()),
            )
            yield* jouer([
              { nom: "read", entree: { filePath: path.join(dir, "a.txt") } },
              { nom: "grep", entree: { pattern: "un", include: "*.txt" } },
              { nom: "glob", entree: { pattern: "*.txt" } },
              bash("ls"),
            ])
            // Trois regards légers : la fin de `read`, `grep` et `glob`. Celle de `bash`, et chaque demande au modèle : un parcours.
            expect(regards.mock.calls.filter(([complet]) => complet === false)).toHaveLength(3)
          }),
        { config: config() },
      ),
    DUREE_MAX,
  )

  const ouvrirProjet = Effect.fn(function* (bornes: { entrees?: number; duree?: number } = {}) {
    // Chargé ici : sans le module, les autres essais disent encore ce que le modèle a reçu.
    const { SecretsDuProjet } = yield* Effect.promise(() => import("@/kua/secrets-projet"))
    const dossier = yield* Effect.acquireRelease(
      Effect.promise(() => tmpdir()),
      (un) => Effect.promise(() => un[Symbol.asyncDispose]()),
    )
    return { dossier: dossier.path, projet: new SecretsDuProjet(dossier.path, bornes) }
  })

  it.live("un fichier inchangé n'est lu qu'une fois ; changé, il l'est une fois de plus, et l'ancienne valeur reste masquée", () =>
    Effect.gen(function* () {
      const { dossier, projet } = yield* ouvrirProjet()
      poser(dossier, { ".env": ENV, "node_modules/p/.env": ENV, "a/b/c/d/e/f/.env": `API_KEY=${AUTRE}\n` })
      for (let tour = 0; tour < 20; tour++) yield* Effect.promise(() => projet.regarder())
      // Celui du projet et le plus profond ; pas les paquets.
      expect(projet.lectures).toBe(2)
      expect(projet.masquer(AUTRE)).toBe(DITE)
      expect(projet.parcours).toBe(20)
      const neuve = [...MORCEAUX].reverse().join("")
      writeFileSync(path.join(dossier, ".env"), `API_KEY=${neuve}\n`)
      utimesSync(path.join(dossier, ".env"), 1, 1)
      yield* Effect.promise(() => projet.regarder())
      expect(projet.lectures).toBe(3)
      expect(projet.masquer(`${CLE} ${neuve}`)).toBe(`${DITE} ${DITE}`)
      // Un regard léger voit le fichier connu changer, sans nouveau parcours.
      const derniere = `${AUTRE}7Lk`
      writeFileSync(path.join(dossier, ".env"), `DERNIERE_KEY=${derniere}\n`)
      yield* Effect.promise(() => projet.regarder(false))
      expect(projet.masquer(derniere)).toBe("[valeur de DERNIERE_KEY masquée par Kua]")
      expect(projet.parcours).toBe(21)
      expect(projet.aDire()).toBeUndefined()
    }),
  )

  it.live("un lien est suivi dans le projet, jamais dehors ; un tube ne bloque rien ; trop gros ou trop nombreux se dit", () =>
    Effect.gen(function* () {
      const { dossier, projet } = yield* ouvrirProjet()
      const ailleurs = yield* ouvrirProjet()
      const dehors = AUTRE
      poser(ailleurs.dossier, { "prive.txt": `API_KEY=${dehors}\n` })
      poser(dossier, { "vrai.txt": ENV, ".env.gros": `GROS=1\n${"#\n".repeat(200_000)}` })
      symlinkSync(path.join(dossier, "vrai.txt"), path.join(dossier, ".env"))
      symlinkSync(path.join(ailleurs.dossier, "prive.txt"), path.join(dossier, ".env.dehors"))
      symlinkSync(path.join(dossier, "absent"), path.join(dossier, ".env.casse"))
      mkdirSync(path.join(dossier, ".env.dossier"))
      expect(Bun.spawnSync(["mkfifo", path.join(dossier, ".env.tube")]).exitCode).toBe(0)
      yield* awaitWithTimeout(Effect.promise(() => projet.regarder()), "la lecture est restée bloquée", DELAI)
      expect(projet.masquer(`${CLE} ${dehors}`)).toBe(`${DITE} ${dehors}`)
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

  it.live("un dossier qui ne se liste pas, un .env qui n'est pas un texte : dits une fois", () =>
    Effect.gen(function* () {
      for (const [fichiers, ferme, attendu] of [
        [{ "ferme/.env": ENV }, "ferme", "ferme"],
        [{ ".env.nul": "A=1\0\n", "presentation.key": "K\0\n" }, undefined, ".env.nul"],
      ] as const) {
        const { dossier, projet } = yield* ouvrirProjet()
        poser(dossier, { ".env": ENV, ...fichiers })
        yield* Effect.acquireUseRelease(
          Effect.sync(() => ferme && chmodSync(path.join(dossier, ferme), 0o311)),
          () => Effect.promise(() => projet.regarder()),
          () => Effect.sync(() => ferme && chmodSync(path.join(dossier, ferme), 0o755)),
        )
        const dit = projet.aDire()
        expect(dit).toContain(attendu)
        expect(dit).not.toContain("presentation.key")
        expect(projet.masquer(CLE)).toBe(DITE)
        yield* Effect.promise(() => projet.regarder())
        expect(projet.aDire()).toBeUndefined()
      }
    }),
  )

  /** Ce que reçoit le modèle quand l'utilisateur demande un message de commit. */
  const rediger = async (depot: string) => {
    const envois: string[] = []
    const modele = spyOn(CommitMessageRuntime, "model").mockResolvedValue({ providerID: "test", id: "petit" } as never)
    const envoi = spyOn(CommitMessageRuntime, "generate").mockImplementation(async (demande) => {
      envois.push(JSON.stringify(demande.messages))
      return "chore: essai"
    })
    try {
      await generateCommitMessage({ path: depot })
    } finally {
      modele.mockRestore()
      envoi.mockRestore()
    }
    expect(envois).toHaveLength(1)
    return envois[0]!
  }
  const enregistrer = (depot: string, fichiers: Record<string, string>) => {
    poser(depot, fichiers)
    for (const args of [["add", "-A"], ["commit", "-q", "-m", "depart"]])
      execFileSync(
        "git",
        ["-c", "user.name=Essai", "-c", "user.email=essai@example.invalid", "-c", "commit.gpgsign=false", ...args],
        { cwd: depot },
      )
  }

  it.live("le message de commit : ni la clé copiée dans un fichier suivi, ni l'ancienne clé du .env ; le reste oui", () =>
    Effect.promise(async () => {
      await using depot = await tmpdir({ git: true })
      enregistrer(depot.path, { "sous/.env": `API_KEY=${AUTRE}\n`, "notes.txt": "un\n" })
      poser(depot.path, { "sous/.env": ENV, "notes.txt": `un\nligne ordinaire\ncle ${CLE}\n` })
      const envoi = await rediger(depot.path)
      for (const valeur of [...MORCEAUX, AUTRE]) expect(envoi).not.toContain(valeur)
      for (const attendu of ["sous/.env", "ligne ordinaire", DITE]) expect(envoi).toContain(attendu)
    }),
  )

  it.live("le message de commit d'un dépôt rangé dans le dossier ouvert : la clé du dossier ouvert n'y part pas", () =>
    provideTmpdirServer(
      ({ dir }) =>
        Effect.gen(function* () {
          // Le dossier est ouvert ; aucune conversation n'y a commencé.
          yield* Config.Service.use((reglages) => reglages.get())
          const depot = path.join(dir, "app")
          mkdirSync(depot)
          execFileSync("git", ["init", "-q"], { cwd: depot })
          enregistrer(depot, { "notes.txt": "un\n" })
          poser(dir, { ".env": ENV, "app/notes.txt": `un\nligne ordinaire\ncle ${CLE}\n` })
          const envoi = yield* Effect.promise(() => rediger(depot))
          for (const morceau of MORCEAUX) expect(envoi).not.toContain(morceau)
          for (const attendu of ["ligne ordinaire", DITE]) expect(envoi).toContain(attendu)
        }),
      { config: config() },
    ),
  )

  it.live("trop d'entrées, ou un parcours trop long : dit une fois, et ce qui est connu reste masqué", () =>
    Effect.gen(function* () {
      const { dossier, projet } = yield* ouvrirProjet({ entrees: 10 })
      poser(dossier, { ".env": ENV })
      yield* Effect.promise(() => projet.regarder())
      expect(projet.aDire()).toBeUndefined()
      poser(dossier, Object.fromEntries(Array.from({ length: 20 }, (_, rang) => [`d${rang}/a.txt`, "a"])))
      yield* Effect.promise(() => projet.regarder())
      expect(projet.aDire()).toContain("too many")
      yield* Effect.promise(() => projet.regarder())
      expect(projet.aDire()).toBeUndefined()
      expect(projet.masquer(CLE)).toBe(DITE)

      const presse = yield* ouvrirProjet({ duree: 0 })
      poser(presse.dossier, { ".env": ENV })
      yield* Effect.promise(() => presse.projet.regarder())
      expect(presse.projet.aDire()).toContain("too many")
    }),
  )
})
