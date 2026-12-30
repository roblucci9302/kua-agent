// kua : « Envoyer maintenant » sur un message en attente. Couture : la vraie boucle du moteur et sa vraie file
// (SessionPrompt.prompt) face au faux fournisseur de test, qui retient la première réponse ; l'envoi immédiat entre par
// `envoyerMaintenant`, ce que la route `/kua/envoyer-maintenant` appelle.
import { describe, expect } from "bun:test"
import { existsSync } from "node:fs"
import path from "node:path"
import { Effect, Exit, Fiber } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { Bus } from "@/bus"
import { EventV2Bridge } from "@/event-v2-bridge"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { KiloSession } from "@/kilocode/session"
import { KiloSessionPromptQueue } from "@/kilocode/session/prompt-queue"
import { prendre, remplacee } from "@/kua/envoi-marque"
import { envoyerMaintenant } from "@/kua/envoyer-maintenant"
import { Permission } from "@/permission"
import { SessionCompaction } from "@/session/compaction"
import { SessionPrompt } from "@/session/prompt"
import { SessionRunState } from "@/session/run-state"
import { MessageID, type SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { pollWithTimeout, testEffect } from "../lib/effect"
import { reply, TestLLMServer } from "../lib/llm-server"

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
      SessionRunState.node,
      SessionCompaction.node,
      SessionProjector.node,
      Session.node,
      SessionStatus.node,
      Permission.node,
      BackgroundJob.node,
      Database.node,
      EventV2Bridge.node,
      CrossSpawnSpawner.node,
      LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] }),
      LayerNode.make({ service: MemoryService.Service, layer: MemoryService.layer, deps: [] }),
    ]),
    [[KiloSessions.node, KiloSessions.testLayer]],
  ),
)

const config = (url: string) => ({
  model: "test/test-model",
  enabled_providers: ["test"],
  snapshot: false,
  permission: { "*": "allow" as const },
  provider: {
    test: {
      npm: "@ai-sdk/openai-compatible",
      models: { "test-model": { name: "Test", limit: { context: 100000, output: 10000 } } },
      options: { apiKey: "test-key", baseURL: url },
    },
  },
})
const avecAccord = (url: string) => ({ ...config(url), permission: { "*": "allow" as const, bash: "ask" as const } })

/** Une conversation, ce que le moteur y publie, et de quoi lui écrire. */
const ouvrir = Effect.fn(function* () {
  const llm = yield* TestLLMServer
  const sessions = yield* Session.Service
  const moteur = yield* SessionPrompt.Service
  const events = yield* EventV2Bridge.Service
  // Un titre donné : le moteur n'en demande pas un au modèle.
  const session = yield* sessions.create({ title: "Envoyer maintenant" })
  const vu = { morceaux: 0, fins: [] as unknown[] }
  const arreter = yield* events.listen((event) =>
    Effect.sync(() => {
      if (event.type === "message.part.delta") vu.morceaux += 1
    }),
  )
  // La fin d'un tour passe par l'ancien bus, livrée après coup : elle s'attend (voir `finsVues`).
  const oublier = yield* Effect.sync(() =>
    Bus.subscribe(KiloSession.Event.TurnClose, (event) => {
      vu.fins.push(event.properties.reason)
    }),
  )
  yield* Effect.addFinalizer(() => arreter.pipe(Effect.andThen(Effect.sync(oublier))))
  const demander = (text: string) => {
    const id = MessageID.ascending()
    return moteur
      .prompt({ sessionID: session.id, messageID: id, parts: [{ type: "text", text }] })
      .pipe(Effect.forkChild, Effect.map((travail) => ({ id, travail })))
  }
  return { llm, sessions, session, vu, demander }
})

const enAttente = (sessionID: SessionID, nombre: number) =>
  pollWithTimeout(
    Effect.sync(() => KiloSessionPromptQueue.snapshot(sessionID).length === nombre || undefined),
    `la file n'a pas ${nombre} message(s)`,
  )

const finsVues = (vu: { fins: unknown[] }, attendues: string[]) =>
  pollWithTimeout(
    Effect.sync(() => vu.fins.length >= attendues.length || undefined),
    "la fin des tours n'est pas annoncée",
  ).pipe(Effect.andThen(Effect.sync(() => expect(vu.fins).toEqual(attendues))))

/** La première réponse a commencé à s'écrire, puis ne finit jamais. */
const retenue = Effect.fn(function* () {
  const monde = yield* ouvrir()
  yield* monde.llm.push(reply().text("DEBUT_ECRIT").hang())
  const premiere = yield* monde.demander("PREMIERE")
  yield* pollWithTimeout(
    Effect.sync(() => monde.vu.morceaux > 0 || undefined),
    "la réponse n'a pas commencé",
  )
  return { ...monde, premiere }
})

const compter = (texte: string, motif: string) => texte.split(motif).length - 1

describe("kua envoyer maintenant, moteur", () => {
  it.live(
    "la réponse s'arrête, ce qui est écrit reste, et mon message part une seule fois",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { llm, sessions, session, vu, demander, premiere } = yield* retenue()
            yield* llm.push(reply().text("REPONSE_SUIVANTE").stop())
            const seconde = yield* demander("MAINTENANT")
            yield* enAttente(session.id, 1)

            expect(yield* envoyerMaintenant(session.id, seconde.id)).toBe(true)
            yield* Fiber.join(premiere.travail)
            yield* Fiber.join(seconde.travail)

            expect(yield* llm.calls).toBe(2)
            const requete = JSON.stringify((yield* llm.inputs)[1])
            expect(compter(requete, "MAINTENANT")).toBe(1)
            expect(requete).toContain("DEBUT_ECRIT")
            const messages = yield* sessions.messages({ sessionID: session.id })
            const textes = messages.flatMap(({ parts }) => parts.flatMap((p) => (p.type === "text" ? [p.text] : [])))
            expect(textes).toEqual(["PREMIERE", "DEBUT_ECRIT", "MAINTENANT", "REPONSE_SUIVANTE"])
            expect(messages.flatMap(({ info }) => (info.role === "assistant" && info.error ? [info.error] : []))).toEqual(
              [],
            )
            yield* finsVues(vu, ["superseded", "completed"])
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "coupée en pleine réflexion : la réponse n'est ni finie, ni en erreur, et ne repart pas vers le modèle",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { llm, sessions, session, vu, demander } = yield* ouvrir()
            yield* llm.push(reply().reason("REFLEXION").hang(), reply().text("SUITE").stop())
            const premiere = yield* demander("PREMIERE")
            yield* pollWithTimeout(
              Effect.sync(() => vu.morceaux > 0 || undefined),
              "la réflexion n'a pas commencé",
            )
            const seconde = yield* demander("MAINTENANT")
            yield* enAttente(session.id, 1)

            expect(yield* envoyerMaintenant(session.id, seconde.id)).toBe(true)
            yield* Fiber.join(premiere.travail)
            yield* Fiber.join(seconde.travail)

            const requete = JSON.stringify((yield* llm.inputs)[1])
            expect(requete).not.toContain("REFLEXION")
            expect(requete).not.toContain('"role":"assistant"')
            const reponses = (yield* sessions.messages({ sessionID: session.id })).flatMap(({ info }) =>
              info.role === "assistant" ? [{ fin: info.finish, erreur: info.error }] : [],
            )
            expect(reponses).toEqual([
              { fin: "superseded", erreur: undefined },
              { fin: "stop", erreur: undefined },
            ])
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "seul le premier de la file part ; le second reste derrière lui",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { llm, session, demander, premiere } = yield* retenue()
            const porte = Promise.withResolvers<void>()
            yield* llm.push(reply().wait(porte.promise).text("UNE").stop(), reply().text("DEUX").stop())
            const seconde = yield* demander("SECONDE")
            yield* enAttente(session.id, 1)
            const troisieme = yield* demander("TROISIEME")
            yield* enAttente(session.id, 2)

            expect(yield* envoyerMaintenant(session.id, troisieme.id)).toBe(false)
            expect(yield* llm.calls).toBe(1)
            expect(yield* envoyerMaintenant(session.id, seconde.id)).toBe(true)
            yield* llm.wait(2)
            expect(KiloSessionPromptQueue.snapshot(session.id)).toEqual([troisieme.id])
            expect(JSON.stringify((yield* llm.inputs)[1])).not.toContain("TROISIEME")
            porte.resolve()
            yield* Fiber.join(premiere.travail)
            yield* Fiber.join(seconde.travail)
            yield* Fiber.join(troisieme.travail)
            expect(yield* llm.calls).toBe(3)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "un message déjà parti : non, et la réponse qu'on lui écrit va au bout",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { llm, session, vu, demander } = yield* ouvrir()
            const porte = Promise.withResolvers<void>()
            yield* llm.push(reply().wait(porte.promise).text("ENTIERE").stop())
            const seule = yield* demander("PARTIE")
            yield* llm.wait(1)

            expect(yield* envoyerMaintenant(session.id, seule.id)).toBe(false)
            porte.resolve()
            const fin = yield* Fiber.join(seule.travail)
            expect(fin.parts.some((p) => p.type === "text" && p.text === "ENTIERE")).toBe(true)
            yield* finsVues(vu, ["completed"])
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "un message inconnu : non, rien ne s'arrête",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { llm, session, demander } = yield* ouvrir()
            const porte = Promise.withResolvers<void>()
            yield* llm.push(reply().wait(porte.promise).text("ENTIERE").stop(), reply().text("SUITE").stop())
            const premiere = yield* demander("PREMIERE")
            yield* llm.wait(1)
            const seconde = yield* demander("SECONDE")
            yield* enAttente(session.id, 1)

            expect(yield* envoyerMaintenant(session.id, MessageID.ascending())).toBe(false)
            expect(KiloSessionPromptQueue.snapshot(session.id)).toEqual([seconde.id])
            porte.resolve()
            const fin = yield* Fiber.join(premiere.travail)
            yield* Fiber.join(seconde.travail)
            expect(fin.info.role === "assistant" && fin.info.error).toBeFalsy()
            expect(yield* llm.calls).toBe(2)
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "un double clic n'arrête qu'une fois",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { llm, session, vu, demander, premiere } = yield* retenue()
            yield* llm.push(reply().text("SUITE").stop())
            const seconde = yield* demander("MAINTENANT")
            yield* enAttente(session.id, 1)

            const clics = yield* Effect.all(
              [envoyerMaintenant(session.id, seconde.id), envoyerMaintenant(session.id, seconde.id)],
              { concurrency: "unbounded" },
            )
            expect(clics.filter(Boolean)).toHaveLength(1)
            yield* Fiber.join(premiere.travail)
            yield* Fiber.join(seconde.travail)
            expect(yield* llm.calls).toBe(2)
            yield* finsVues(vu, ["superseded", "completed"])
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "une demande d'accord ouverte disparaît et rien n'est lancé",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const { llm, session, demander } = yield* ouvrir()
            const permission = yield* Permission.Service
            const marque = path.join(dir, "lancee")
            yield* llm.push(
              reply().tool("bash", { command: `touch "${marque}"`, description: "marque" }),
              reply().text("SUITE").stop(),
            )
            const premiere = yield* demander("PREMIERE")
            const carte = yield* pollWithTimeout(
              permission.list().pipe(Effect.map((liste) => liste[0])),
              "aucune demande d'accord",
            )
            const seconde = yield* demander("MAINTENANT")
            yield* enAttente(session.id, 1)

            expect(yield* envoyerMaintenant(session.id, seconde.id)).toBe(true)
            yield* Fiber.join(premiere.travail)
            yield* Fiber.join(seconde.travail)
            expect(yield* permission.list()).toEqual([])
            // Une réponse tardive à la carte refermée ne fait rien repartir.
            const tardif = yield* Effect.exit(permission.reply({ requestID: carte.id, reply: "once", interactive: true }))
            expect(Exit.isFailure(tardif)).toBe(true)
            expect(existsSync(marque)).toBe(false)
            expect(yield* llm.calls).toBe(2)
          }),
        { config: avecAccord },
      ),
    30000,
  )

  it.live(
    "une carte d'une autre conversation, acceptée au même moment, n'est annoncée qu'une fois, et acceptée",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const autre = yield* ouvrir()
            const permission = yield* Permission.Service
            const annonces: string[] = []
            const taire = yield* (yield* EventV2Bridge.Service).listen((event) =>
              Effect.sync(() => {
                if (event.type === Permission.Event.Replied.type) annonces.push((event.data as { reply: string }).reply) // le type du signal est vérifié
              }),
            )
            yield* Effect.addFinalizer(() => taire)
            yield* autre.llm.push(reply().tool("bash", { command: "echo ailleurs", description: "ailleurs" }))
            const ailleurs = yield* autre.demander("AILLEURS")
            const carte = yield* pollWithTimeout(
              permission.list().pipe(Effect.map((liste) => liste[0])),
              "aucune demande d'accord",
            )
            const { llm, session, demander, premiere } = yield* retenue()
            yield* llm.push(reply().text("SUITE").stop(), reply().text("FIN").stop())
            const seconde = yield* demander("MAINTENANT")
            yield* enAttente(session.id, 1)

            const [parti] = yield* Effect.all(
              [
                envoyerMaintenant(session.id, seconde.id),
                permission.reply({ requestID: carte.id, reply: "once", interactive: true }),
              ],
              { concurrency: "unbounded" },
            )
            expect(parti).toBe(true)
            yield* Fiber.join(premiere.travail)
            yield* Fiber.join(seconde.travail)
            yield* Fiber.join(ailleurs.travail)
            expect(annonces).toEqual(["once"])
          }),
        { config: avecAccord },
      ),
    30000,
  )

  /** Une file tenue à la main : le premier message a la main sans qu'aucune réponse ne tourne, le second attend. */
  const fileSansReponse = Effect.fn(function* () {
    const { session } = yield* ouvrir()
    const porte = Promise.withResolvers<void>()
    const [premier, second] = [MessageID.ascending(), MessageID.ascending()]
    const poser = (id: MessageID) =>
      KiloSessionPromptQueue.enqueue(session.id, id, Effect.promise(() => porte.promise), Effect.void).pipe(
        Effect.forkChild({ startImmediately: true }),
      )
    const travaux = [yield* poser(premier)]
    yield* pollWithTimeout(
      Effect.sync(() => KiloSessionPromptQueue.active(session.id) === premier || undefined),
      "le premier message n'a pas la main",
    )
    travaux.push(yield* poser(second))
    yield* enAttente(session.id, 1)
    const finir = Effect.gen(function* () {
      porte.resolve()
      yield* Effect.forEach(travaux, Fiber.join)
    })
    return { sessionID: session.id, second, finir }
  })

  it.live(
    "aucune réponse ne tourne encore : non, et le clic suivant n'est pas perdu",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { sessionID, second, finir } = yield* fileSansReponse()
            expect(yield* envoyerMaintenant(sessionID, second)).toBe(false)
            expect(remplacee(sessionID)).toBe(false)
            expect(prendre(sessionID, second)).toBe(true)
            yield* finir
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "« Arrêter » juste après le clic retire la marque : le tour ne passe plus pour remplacé",
    () =>
      provideTmpdirServer(
        () =>
          Effect.gen(function* () {
            const { sessionID, second, finir } = yield* fileSansReponse()
            expect(prendre(sessionID, second)).toBe(true)
            expect(remplacee(sessionID)).toBe(true)
            yield* KiloSessionPromptQueue.cancel(sessionID)
            expect(remplacee(sessionID)).toBe(false)
            yield* finir
          }),
        { config },
      ),
    30000,
  )
})
