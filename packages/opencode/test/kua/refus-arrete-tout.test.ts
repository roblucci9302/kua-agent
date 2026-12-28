// kua : un refus sans message, donné d'un clic, vaut Stop pour toute la famille : l'agent refusé, celui qui l'a envoyé et
// ses frères. Coutures : le vrai service de conversation (SessionPrompt.prompt) face au faux modèle, la réponse à la carte
// (Permission.reply) telle que l'écran l'envoie, et le vrai déclencheur des réveils (Fire). « Aucune demande de plus » se
// prouve par un fait : un message envoyé après, dont la demande doit être la seule arrivée au modèle depuis le refus.
import { afterAll, describe, expect } from "bun:test"
import { existsSync } from "node:fs"
import path from "node:path"
import { Effect, Fiber } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { AppRuntime } from "@/effect/app-runtime"
import { InstanceRef } from "@/effect/instance-ref"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { fireLayer } from "@/kilocode/wakeup/resume"
import { Fire, ID as ReveilID } from "@/kilocode/wakeup/schema"
import { Permission } from "@/permission"
import { InstanceStore } from "@/project/instance-store"
import { SessionPrompt } from "@/session/prompt"
import type { SessionID } from "@/session/schema"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { awaitWithTimeout, pollWithTimeout, testEffect } from "../lib/effect"
import { raw, reply, TestLLMServer } from "../lib/llm-server"

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
      SessionProjector.node,
      Session.node,
      SessionStatus.node,
      Permission.node,
      BackgroundJob.node,
      Database.node,
      CrossSpawnSpawner.node,
      LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] }),
      LayerNode.make({ service: MemoryService.Service, layer: MemoryService.layer, deps: [] }),
    ]),
    [[KiloSessions.node, KiloSessions.testLayer]],
  ),
)

afterAll(async () => {
  await AppRuntime.dispose()
})

const DELAI = "15 seconds"
const DUREE_MAX = 60000
const RACINE = "DEMANDE_RACINE"
const SUIVANT = "MESSAGE_SUIVANT"
const REPONSE = "REPONSE_AU_MESSAGE_SUIVANT"
const REFUSE = "The user rejected permission to use this specific tool call."

type Experimental = { continue_loop_on_deny: boolean }

function config(url: string, plus: { bash?: Record<string, "ask" | "deny">; experimental?: Experimental } = {}) {
  return {
    model: "test/test-model",
    enabled_providers: ["test"],
    snapshot: false,
    subagent_depth: 2,
    command: { suite: { template: SUIVANT, description: "Reprend le travail" } },
    permission: { "*": "allow" as const, bash: plus.bash ?? { "*": "ask" as const } },
    ...(plus.experimental ? { experimental: plus.experimental } : {}),
    provider: {
      test: {
        npm: "@ai-sdk/openai-compatible",
        models: { "test-model": { name: "Test", limit: { context: 100000, output: 10000 } } },
        options: { apiKey: "test-key", baseURL: url },
      },
    },
  }
}

type Demande = { body: Record<string, unknown> }

/** Une demande de l'agent chargé de `tache` : la sienne, et non celle d'un agent plus haut, qui cite aussi la tâche. */
const de = (tache: string, plusHaut: string[] = [RACINE]) => (demande: Demande) => {
  const texte = JSON.stringify(demande.body)
  return texte.includes(tache) && !plusHaut.some((nom) => texte.includes(nom))
}

const morceau = (delta: object, fin?: string) => ({
  id: "chatcmpl-test",
  object: "chat.completion.chunk",
  choices: [{ delta, ...(fin ? { finish_reason: fin } : {}) }],
})

/** Une réponse du modèle qui lance plusieurs outils à la fois. */
const ensemble = (...appels: { nom: string; entree: object }[]) =>
  raw({
    head: [morceau({ role: "assistant" })],
    tail: [
      ...appels.map(({ nom, entree }, index) =>
        morceau({
          tool_calls: [
            { index, id: `call_${nom}_${index}`, type: "function", function: { name: nom, arguments: JSON.stringify(entree) } },
          ],
        }),
      ),
      morceau({}, "tool_calls"),
    ],
  })

const envoyer = (tache: string) => ({
  nom: "task",
  entree: { description: tache, prompt: tache, subagent_type: "general" },
})
const toucher = (fichier: string) => ({
  nom: "bash",
  entree: { command: `touch ${fichier}`, description: "Crée le témoin" },
})

const demarrer = Effect.fn(function* () {
  // Un titre donné : le moteur n'en demande pas un au modèle.
  const session = yield* (yield* Session.Service).create({ title: "Famille" })
  const tour = yield* (yield* SessionPrompt.Service)
    .prompt({ sessionID: session.id, parts: [{ type: "text", text: RACINE }] })
    .pipe(Effect.forkScoped)
  return { id: session.id, tour }
})

const attendreLaCarte = Effect.fn(function* (fichier: string) {
  const permission = yield* Permission.Service
  return yield* pollWithTimeout(
    permission
      .list()
      .pipe(Effect.map((liste) => liste.find((carte) => carte.patterns.some((motif) => motif.includes(fichier))))),
    `aucune carte pour ${fichier}`,
    DELAI,
  )
})

const auRepos = Effect.fn(function* (id: SessionID) {
  const status = yield* SessionStatus.Service
  yield* pollWithTimeout(
    status.get(id).pipe(Effect.map((etat) => (etat.type === "idle" ? true : undefined))),
    "la conversation n'est jamais revenue au repos",
    DELAI,
  )
})

const enPause = Effect.fn(function* (id: SessionID) {
  const prompt = yield* SessionPrompt.Service
  yield* pollWithTimeout(
    prompt.paused(id).pipe(Effect.map((pause) => (pause ? true : undefined))),
    "la conversation n'est pas en pause",
    DELAI,
  )
})

const refuser = Effect.fn(function* (requestID: Permission.Request["id"]) {
  yield* (yield* Permission.Service).reply({ requestID, reply: "reject", interactive: true })
})

const erreursDe = Effect.fn(function* (id: SessionID) {
  const messages = yield* (yield* Session.Service).messages({ sessionID: id })
  return {
    outils: messages.flatMap((message) =>
      message.parts.flatMap((part) => (part.type === "tool" && part.state.status === "error" ? [part.state.error] : [])),
    ),
    messages: messages.flatMap((message) =>
      message.info.role === "assistant" && message.info.error ? [message.info.error.name] : [],
    ),
  }
})

/** L'utilisateur écrit : sa demande a sa réponse, et elle est la seule arrivée au modèle depuis `avant`. */
const ecrire = Effect.fn(function* (id: SessionID, avant: number, commande = false) {
  const llm = yield* TestLLMServer
  const prompt = yield* SessionPrompt.Service
  yield* llm.textMatch((demande) => JSON.stringify(demande.body).includes(SUIVANT), REPONSE)
  const suite = yield* awaitWithTimeout(
    commande
      ? prompt.command({ sessionID: id, command: "suite", arguments: "" })
      : prompt.prompt({ sessionID: id, parts: [{ type: "text", text: SUIVANT }] }),
    "le message suivant n'a jamais eu de réponse",
    DELAI,
  )
  expect(suite.parts.some((part) => part.type === "text" && part.text === REPONSE)).toBe(true)
  const depuis = (yield* llm.inputs).slice(avant).map((demande) => JSON.stringify(demande))
  expect(depuis).toHaveLength(1)
  expect(depuis[0]).toContain(SUIVANT)
})

describe("kua refus famille", () => {
  it.live(
    "un agent secondaire refusé : lui et l'agent principal s'arrêtent, sans demande de plus au modèle",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            yield* llm.push(ensemble(envoyer("TACHE_A")))
            yield* llm.pushMatch(de("TACHE_A"), ensemble(toucher("a.txt")))
            const { id, tour } = yield* demarrer()
            const carte = yield* attendreLaCarte("a.txt")
            expect(carte.sessionID).not.toBe(id)
            const avant = yield* llm.calls
            yield* refuser(carte.id)
            yield* awaitWithTimeout(Fiber.join(tour), "l'agent principal ne s'est pas arrêté", DELAI)
            yield* auRepos(id)
            yield* auRepos(carte.sessionID)
            // L'agent refusé dit le refus, jamais « interrompu ».
            expect(yield* erreursDe(carte.sessionID)).toEqual({ outils: [REFUSE], messages: [] })
            expect(existsSync(path.join(dir, "a.txt"))).toBe(false)
            yield* ecrire(id, avant)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "l'agent principal refusé pendant qu'un agent secondaire travaille : les deux s'arrêtent, et le fil dit le refus",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            yield* llm.push(ensemble(toucher("racine.txt"), envoyer("TACHE_A")))
            yield* llm.pushMatch(de("TACHE_A"), reply().hang())
            const { id, tour } = yield* demarrer()
            const carte = yield* attendreLaCarte("racine.txt")
            expect(carte.sessionID).toBe(id)
            yield* awaitWithTimeout(llm.wait(2), "l'agent secondaire n'a rien demandé au modèle", DELAI)
            const enfant = (yield* (yield* Session.Service).children(id))[0]
            if (!enfant) throw new Error("agent secondaire attendu")
            const avant = yield* llm.calls
            yield* refuser(carte.id)
            yield* awaitWithTimeout(Fiber.join(tour), "l'agent principal ne s'est pas arrêté", DELAI)
            yield* auRepos(enfant.id)
            const erreurs = yield* erreursDe(id)
            expect(erreurs.outils).toContain(REFUSE)
            expect(erreurs.messages).toEqual([])
            expect(existsSync(path.join(dir, "racine.txt"))).toBe(false)
            yield* ecrire(id, avant)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "des frères en marche : l'un attend le modèle, l'autre une carte ; les deux s'arrêtent et la carte se ferme",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            yield* llm.push(ensemble(envoyer("TACHE_A"), envoyer("TACHE_B"), envoyer("TACHE_C")))
            yield* llm.pushMatch(de("TACHE_A"), ensemble(toucher("a.txt")))
            yield* llm.pushMatch(de("TACHE_B"), ensemble(toucher("b.txt")))
            yield* llm.pushMatch(de("TACHE_C"), reply().hang())
            const { id, tour } = yield* demarrer()
            const refusee = yield* attendreLaCarte("a.txt")
            const soeur = yield* attendreLaCarte("b.txt")
            yield* awaitWithTimeout(llm.wait(4), "un frère n'a rien demandé au modèle", DELAI)
            const avant = yield* llm.calls
            yield* refuser(refusee.id)
            yield* awaitWithTimeout(Fiber.join(tour), "l'agent principal ne s'est pas arrêté", DELAI)
            const permission = yield* Permission.Service
            yield* pollWithTimeout(
              permission.list().pipe(Effect.map((liste) => (liste.length === 0 ? true : undefined))),
              "la carte du frère est restée ouverte",
              DELAI,
            )
            const enfants = yield* (yield* Session.Service).children(id)
            expect(enfants).toHaveLength(3)
            for (const enfant of enfants) yield* auRepos(enfant.id)
            expect(yield* erreursDe(refusee.sessionID)).toEqual({ outils: [REFUSE], messages: [] })
            // Le frère n'a pas été refusé : son fil ne le prétend pas.
            expect((yield* erreursDe(soeur.sessionID)).outils).not.toContain(REFUSE)
            for (const nom of ["a.txt", "b.txt"]) expect(existsSync(path.join(dir, nom))).toBe(false)
            yield* ecrire(id, avant)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "un petit-enfant refusé : toute la famille s'arrête, l'oncle compris",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            // Deux agents partent ensemble, dans un ordre inconnu : chaque réponse nomme le sien.
            yield* llm.pushMatch(de(RACINE, []), ensemble(envoyer("TACHE_C")))
            yield* llm.pushMatch(de("TACHE_C"), reply().hang())
            yield* llm.pushMatch(de("TACHE_A"), ensemble(envoyer("SOUS_TACHE")))
            yield* llm.pushMatch(de("SOUS_TACHE", [RACINE, "TACHE_A"]), ensemble(toucher("petit.txt")))
            const { id, tour } = yield* demarrer()
            // L'agent du milieu, posé à la main : un agent secondaire ordinaire n'a pas le droit d'en envoyer d'autres.
            const sessions = yield* Session.Service
            const milieu = yield* sessions.create({ parentID: id, title: "Milieu" })
            const sien = yield* (yield* SessionPrompt.Service)
              .prompt({ sessionID: milieu.id, parts: [{ type: "text", text: "TACHE_A" }] })
              .pipe(Effect.forkScoped)
            const carte = yield* attendreLaCarte("petit.txt")
            yield* awaitWithTimeout(llm.wait(4), "un agent n'a rien demandé au modèle", DELAI)
            expect((yield* sessions.get(carte.sessionID)).parentID).toBe(milieu.id)
            const avant = yield* llm.calls
            yield* refuser(carte.id)
            yield* awaitWithTimeout(Fiber.join(tour), "l'agent principal ne s'est pas arrêté", DELAI)
            yield* awaitWithTimeout(Fiber.join(sien), "l'agent du milieu ne s'est pas arrêté", DELAI)
            for (const enfant of yield* sessions.children(id)) yield* auRepos(enfant.id)
            expect(yield* erreursDe(carte.sessionID)).toEqual({ outils: [REFUSE], messages: [] })
            expect(existsSync(path.join(dir, "petit.txt"))).toBe(false)
            yield* ecrire(id, avant)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  it.live(
    "deux cartes et un agent secondaire en marche : un seul refus, et le fil dit le refus des deux",
    () =>
      provideTmpdirServer(
        ({ llm }) =>
          Effect.gen(function* () {
            yield* llm.push(ensemble(toucher("un.txt"), toucher("deux.txt"), envoyer("TACHE_A")))
            yield* llm.pushMatch(de("TACHE_A"), reply().hang())
            const { id, tour } = yield* demarrer()
            const carte = yield* attendreLaCarte("un.txt")
            yield* attendreLaCarte("deux.txt")
            yield* awaitWithTimeout(llm.wait(2), "l'agent secondaire n'a rien demandé au modèle", DELAI)
            const avant = yield* llm.calls
            yield* refuser(carte.id)
            yield* awaitWithTimeout(Fiber.join(tour), "l'agent principal ne s'est pas arrêté", DELAI)
            const { outils } = yield* erreursDe(id)
            expect(outils.filter((erreur) => erreur === REFUSE)).toHaveLength(2)
            yield* ecrire(id, avant)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  for (const { secondaire, commande } of [
    { secondaire: true, commande: false },
    { secondaire: false, commande: false },
    { secondaire: true, commande: true },
    { secondaire: false, commande: true },
  ]) {
    it.live(
      `${commande ? "une commande « / » envoyée" : "un message écrit"} juste après le refus part, jamais avalé par l'arrêt (agent ${secondaire ? "secondaire" : "principal"} refusé)`,
      () =>
        provideTmpdirServer(
          ({ llm }) =>
            Effect.gen(function* () {
              yield* llm.push(ensemble(secondaire ? envoyer("TACHE_A") : toucher("a.txt")))
              if (secondaire) yield* llm.pushMatch(de("TACHE_A"), ensemble(toucher("a.txt")))
              const { id, tour } = yield* demarrer()
              const carte = yield* attendreLaCarte("a.txt")
              const avant = yield* llm.calls
              yield* refuser(carte.id)
              // Rien n'est attendu entre les deux : l'arrêt est encore en route.
              yield* ecrire(id, avant, commande)
              yield* awaitWithTimeout(Fiber.join(tour), "l'ancien tour ne s'est pas arrêté", DELAI)
              expect(yield* (yield* SessionPrompt.Service).paused(id)).toBe(false)
            }),
          { config },
        ),
      DUREE_MAX,
    )
  }

  it.live(
    "le résultat d'un agent d'arrière-plan, arrivé après le refus, ne relance rien",
    () =>
      provideTmpdirServer(
        ({ llm }) =>
          Effect.gen(function* () {
            yield* llm.push(ensemble(toucher("a.txt")))
            const { id, tour } = yield* demarrer()
            const carte = yield* attendreLaCarte("a.txt")
            const avant = yield* llm.calls
            yield* refuser(carte.id)
            yield* awaitWithTimeout(Fiber.join(tour), "l'agent ne s'est pas arrêté", DELAI)
            yield* enPause(id)
            // Ce que `task` envoie à la fin d'un agent d'arrière-plan.
            yield* (yield* SessionPrompt.Service).prompt({
              sessionID: id,
              parts: [{ type: "text", synthetic: true, metadata: { background: true }, text: "RESULTAT_TARDIF" }],
            })
            yield* ecrire(id, avant)
          }),
        { config },
      ),
    DUREE_MAX,
  )

  // Ce qui ne change pas : l'agent secondaire continue, l'agent principal aussi, et rien n'est en pause.
  const CONTINUE: { cas: string; reponse: { message?: string; interactive?: boolean }; experimental?: Experimental }[] = [
    { cas: "un refus avec un message", reponse: { message: "lis plutôt le fichier", interactive: true } },
    {
      cas: "continue_loop_on_deny",
      reponse: { interactive: true },
      experimental: { continue_loop_on_deny: true },
    },
    { cas: "un refus automatique, sans personne devant l'écran", reponse: {} },
  ]
  for (const ligne of CONTINUE) {
    it.live(
      `inchangé : ${ligne.cas} laisse l'agent secondaire continuer`,
      () =>
        provideTmpdirServer(
          ({ dir, llm }) =>
            Effect.gen(function* () {
              yield* llm.push(ensemble(envoyer("TACHE_A")))
              yield* llm.pushMatch(de("TACHE_A"), ensemble(toucher("a.txt")))
              yield* llm.textMatch(de("TACHE_A"), "AUTRE_CHEMIN")
              yield* llm.text("SUITE_DE_L_AGENT_PRINCIPAL")
              const { id, tour } = yield* demarrer()
              const carte = yield* attendreLaCarte("a.txt")
              const permission = yield* Permission.Service
              yield* permission.reply({ requestID: carte.id, reply: "reject", ...ligne.reponse })
              const fin = yield* awaitWithTimeout(Fiber.join(tour), "le tour ne finit pas", DELAI)
              expect(fin.parts.some((part) => part.type === "text" && part.text === "SUITE_DE_L_AGENT_PRINCIPAL")).toBe(true)
              expect(yield* llm.calls).toBe(4)
              expect(yield* (yield* SessionPrompt.Service).paused(id)).toBe(false)
              expect(existsSync(path.join(dir, "a.txt"))).toBe(false)
            }),
          { config: (url) => config(url, { experimental: ligne.experimental }) },
        ),
      DUREE_MAX,
    )
  }

  it.live(
    "inchangé : une règle qui interdit, sans carte, laisse l'agent secondaire continuer",
    () =>
      provideTmpdirServer(
        ({ dir, llm }) =>
          Effect.gen(function* () {
            yield* llm.push(ensemble(envoyer("TACHE_A")))
            yield* llm.pushMatch(de("TACHE_A"), ensemble(toucher("a.txt")))
            yield* llm.textMatch(de("TACHE_A"), "AUTRE_CHEMIN")
            yield* llm.text("SUITE_DE_L_AGENT_PRINCIPAL")
            const { id, tour } = yield* demarrer()
            const fin = yield* awaitWithTimeout(Fiber.join(tour), "le tour ne finit pas", DELAI)
            expect(fin.parts.some((part) => part.type === "text" && part.text === "SUITE_DE_L_AGENT_PRINCIPAL")).toBe(true)
            expect(yield* llm.calls).toBe(4)
            expect(yield* (yield* SessionPrompt.Service).paused(id)).toBe(false)
            expect(existsSync(path.join(dir, "a.txt"))).toBe(false)
          }),
        { config: (url) => config(url, { bash: { "*": "ask", "touch a.txt": "deny" } }) },
      ),
    DUREE_MAX,
  )

  for (const kind of ["wakeup", "cron"] as const) {
    it.live(
      `un ${kind === "cron" ? "cron" : "réveil"} armé avant le refus ne relance rien, puis marche après un nouveau message`,
      () =>
        provideTmpdirServer(
          ({ dir, llm }) =>
            Effect.gen(function* () {
              // Le déclencheur des réveils passe par le moteur de l'application : tout l'essai aussi.
              const ctx = yield* Effect.promise(() =>
                AppRuntime.runPromise(InstanceStore.Service.use((store) => store.load({ directory: dir }))),
              )
              const jouer = (sonner: (id: SessionID) => Effect.Effect<void>) =>
                Effect.gen(function* () {
                  yield* llm.push(ensemble(envoyer("TACHE_A")))
                  yield* llm.pushMatch(de("TACHE_A"), ensemble(toucher("a.txt")))
                  const { id, tour } = yield* demarrer()
                  const carte = yield* attendreLaCarte("a.txt")
                  const avant = yield* llm.calls
                  yield* refuser(carte.id)
                  yield* awaitWithTimeout(Fiber.join(tour), "l'agent principal ne s'est pas arrêté", DELAI)
                  yield* enPause(id)
                  yield* sonner(id)
                  yield* ecrire(id, avant)
                  yield* sonner(id)
                  yield* pollWithTimeout(
                    llm.inputs.pipe(
                      Effect.map((demandes) =>
                        JSON.stringify(demandes.at(-1)).includes("RAPPEL_ARME_AVANT") ? true : undefined,
                      ),
                    ),
                    "après un nouveau message, le rappel ne marche plus",
                    DELAI,
                  )
                  yield* auRepos(id)
                })
              const sonner = (sessionID: SessionID) =>
                Fire.use((fire) =>
                  fire.run(
                    {
                      id: ReveilID.ascending(),
                      sessionID,
                      directory: dir,
                      prompt: "RAPPEL_ARME_AVANT",
                      dueAt: Date.now(),
                      created: Date.now(),
                    },
                    { inPlace: true, kind },
                  ),
                ).pipe(Effect.provide(fireLayer))
              yield* Effect.promise(() =>
                AppRuntime.runPromise(
                  jouer(sonner).pipe(
                    Effect.provideService(TestLLMServer, llm),
                    Effect.scoped,
                    Effect.provideService(InstanceRef, ctx),
                  ),
                ),
              )
            }),
          { config },
        ),
      DUREE_MAX,
    )
  }
})
