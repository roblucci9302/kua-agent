// kua : « Réessayer » relance le tour sur la même demande après une erreur du modèle que le moteur sait
// réessayer et qui l'a emporté sur ses nouvelles tentatives (fiche N5a). Règle tenue identique dans le panneau
// (packages/kilo-vscode/tests/unit/kua/reprise.test.ts, même table) : APIError marquée réessayable ou de statut
// 5xx, ou accès refusé (401, 403, M6b-2), en fin de tour ; jamais un ProviderAuthError, un 402, une autre 4xx non
// réessayable, ni un tour de mission (demande sans
// texte de l'utilisateur). Coutures : KiloSessionContinuation.target(), puis la vraie boucle du moteur
// (SessionPrompt.loop avec `resume`) face au faux fournisseur de test.
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { Permission } from "@/permission"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { KiloSessionContinuation } from "@/kilocode/session/continuation"
import { KiloSessionMessageOrder } from "@/kilocode/session/message-order"
import { SessionCompaction } from "@/session/compaction"
import { MessageV2 } from "@/session/message-v2"
import { SessionPrompt } from "@/session/prompt"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { provideTmpdirServer } from "../fixture/fixture"
import { testEffect } from "../lib/effect"
import { TestLLMServer } from "../lib/llm-server"

// Table partagée avec le panneau : nom du cas, erreur du message de l'assistant, demande écrite par
// l'utilisateur (sinon : seulement du texte synthétique, comme un tour de /goal), reprise attendue.
const PANNE = { message: "Internal Server Error", statusCode: 500, isRetryable: true }
const TABLE: { cas: string; erreur: { name: string; data: Record<string, unknown> }; ecrite: boolean; reprise: boolean }[] = [
  { cas: "panne épuisée (500 réessayable)", erreur: { name: "APIError", data: PANNE }, ecrite: true, reprise: true },
  {
    cas: "connexion coupée réessayable",
    erreur: { name: "APIError", data: { message: "Connection refused", isRetryable: true } },
    ecrite: true,
    reprise: true,
  },
  {
    cas: "5xx que le fournisseur ne marque pas réessayable",
    erreur: { name: "APIError", data: { message: "Bad Gateway", statusCode: 502, isRetryable: false } },
    ecrite: true,
    reprise: true,
  },
  { cas: "abandon (inchangé)", erreur: { name: "MessageAbortedError", data: { message: "Aborted" } }, ecrite: true, reprise: true },
  {
    cas: "accès refusé (401)",
    erreur: { name: "APIError", data: { message: "Invalid API key", statusCode: 401, isRetryable: false } },
    ecrite: true,
    reprise: true,
  },
  {
    cas: "accès refusé (403)",
    erreur: { name: "APIError", data: { message: "Forbidden", statusCode: 403, isRetryable: false } },
    ecrite: true,
    reprise: true,
  },
  {
    cas: "accès refusé pendant un tour de mission",
    erreur: { name: "APIError", data: { message: "Forbidden", statusCode: 403, isRetryable: false } },
    ecrite: false,
    reprise: false,
  },
  {
    cas: "limite du jour (402)",
    erreur: { name: "APIError", data: { message: "Plafond", statusCode: 402, isRetryable: false } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "402 marqué réessayable",
    erreur: { name: "APIError", data: { message: "Plafond", statusCode: 402, isRetryable: true } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "429 non réessayable",
    erreur: { name: "APIError", data: { message: "Too Many Requests", statusCode: 429, isRetryable: false } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "erreur d'authentification du fournisseur",
    erreur: { name: "ProviderAuthError", data: { providerID: "faux", message: "Clé refusée" } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "4xx non réessayable (400)",
    erreur: { name: "APIError", data: { message: "Bad Request", statusCode: 400, isRetryable: false } },
    ecrite: true,
    reprise: false,
  },
  {
    cas: "contexte dépassé",
    erreur: { name: "ContextOverflowError", data: { message: "context length exceeded" } },
    ecrite: true,
    reprise: false,
  },
  { cas: "erreur inconnue", erreur: { name: "UnknownError", data: { message: "boom" } }, ecrite: true, reprise: false },
  { cas: "tour de mission en panne", erreur: { name: "APIError", data: PANNE }, ecrite: false, reprise: false },
]

function tour(erreur: { name: string; data: Record<string, unknown> }, ecrite: boolean): MessageV2.WithParts[] {
  const user = {
    info: { id: "msg_user", sessionID: "ses_kua", role: "user", time: { created: 1 } },
    parts: [
      {
        id: "prt_user",
        sessionID: "ses_kua",
        messageID: "msg_user",
        type: "text",
        text: ecrite ? "Explique ce code" : "Continue working toward the goal.",
        ...(ecrite ? {} : { synthetic: true }),
      },
    ],
  }
  const assistant = {
    info: {
      id: "msg_assistant",
      sessionID: "ses_kua",
      role: "assistant",
      parentID: "msg_user",
      time: { created: 2 },
      error: erreur,
    },
    parts: [],
  }
  // as : messages réduits aux champs que lit target(), sans le reste du schéma
  return [user, assistant] as unknown as MessageV2.WithParts[]
}

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
      SessionCompaction.node,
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

function config(url: string) {
  return {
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
  }
}

describe("kua reprise moteur", () => {
  for (const ligne of TABLE) {
    test(`target() : ${ligne.cas} → ${ligne.reprise ? "reprise" : "refus"}`, () => {
      const cible: string | undefined = KiloSessionContinuation.target(tour(ligne.erreur, ligne.ecrite))
      expect(cible).toBe(ligne.reprise ? "msg_assistant" : undefined)
    })
  }

  test("target() : la panne n'est reprise qu'en fin de tour", () => {
    const messages = tour({ name: "APIError", data: PANNE }, true)
    const suivante = {
      info: { id: "msg_user_2", sessionID: "ses_kua", role: "user", time: { created: 3 } },
      parts: [{ id: "prt_2", sessionID: "ses_kua", messageID: "msg_user_2", type: "text", text: "Autre chose" }],
    } as unknown as MessageV2.WithParts // as : message réduit aux champs que lit target()
    expect(KiloSessionContinuation.target([...messages, suivante])).toBeUndefined()
  })

  it.live(
    "boucle : la reprise d'une panne relance le tour sous la même demande, sans second message de l'utilisateur",
    () =>
      provideTmpdirServer(
        ({ llm }) =>
          Effect.gen(function* () {
            const prompt = yield* SessionPrompt.Service
            const sessions = yield* Session.Service
            const session = yield* sessions.create({ title: "Panne" })
            // Une erreur que le moteur ne réessaie pas finit le tour tout de suite ; elle devient ensuite la
            // panne épuisée qu'auraient laissée les cinq tentatives (attente réelle d'une minute évitée).
            yield* llm.error(400, { error: { message: "Bad Request" } })
            const echoue = yield* prompt.prompt({
              sessionID: session.id,
              parts: [{ type: "text", text: "DEMANDE_PANNE" }],
            })
            expect(echoue.info.role).toBe("assistant")
            if (echoue.info.role !== "assistant") return
            expect(echoue.info.error?.name).toBe("APIError")
            const avant = yield* sessions.messages({ sessionID: session.id })
            expect(KiloSessionContinuation.target(avant)).toBeUndefined()

            yield* sessions.updateMessage({
              ...echoue.info,
              error: new MessageV2.APIError(PANNE).toObject() as typeof echoue.info.error, // as : toObject() rend le type large de NamedError
            })
            const panne = yield* sessions.messages({ sessionID: session.id })
            expect(KiloSessionContinuation.target(panne)).toBe(echoue.info.id)

            yield* llm.text("REPONSE_APRES_PANNE")
            const repris = yield* prompt.loop({ sessionID: session.id, resume: echoue.info.id })
            expect(repris.parts.some((part) => part.type === "text" && part.text === "REPONSE_APRES_PANNE")).toBe(true)
            const apres = yield* sessions.messages({ sessionID: session.id })
            const users = apres.filter((message) => message.info.role === "user")
            expect(users).toHaveLength(1)
            expect(repris.info.role === "assistant" && repris.info.parentID).toBe(users[0]!.info.id)
            const requete = JSON.stringify((yield* llm.inputs).at(-1))
            expect(requete).toContain("DEMANDE_PANNE")
            expect(requete).toContain("[TASK RESUMPTION]")
          }),
        { config },
      ),
    30000,
  )

  it.live(
    "boucle : après un résumé refusé par le modèle, la demande suivante a sa réponse, sans retenter le résumé",
    () =>
      provideTmpdirServer(
        ({ llm }) =>
          Effect.gen(function* () {
            const prompt = yield* SessionPrompt.Service
            const sessions = yield* Session.Service
            const session = yield* sessions.create({ title: "Résumé refusé" })
            yield* llm.text("PREMIERE_REPONSE")
            const premier = yield* prompt.prompt({
              sessionID: session.id,
              parts: [{ type: "text", text: "PREMIERE_DEMANDE" }],
            })
            if (premier.info.role !== "assistant") throw new Error("réponse attendue")

            yield* (yield* SessionCompaction.Service).create({
              sessionID: session.id,
              agent: premier.info.agent,
              model: { providerID: premier.info.providerID, modelID: premier.info.modelID },
              auto: false,
            })
            yield* llm.error(400, { error: { message: "Bad Request" } })
            yield* prompt.loop({ sessionID: session.id })
            const refuse = yield* sessions.messages({ sessionID: session.id })
            const resume = refuse.find((message) => message.info.role === "assistant" && message.info.summary)
            // L'erreur du modèle reste celle que l'utilisateur lit.
            expect(resume?.info).toMatchObject({ error: { name: "APIError" } })
            expect(KiloSessionMessageOrder.latest(refuse).tasks).toHaveLength(0)

            const avant = (yield* llm.inputs).length
            yield* llm.text("REPONSE_APRES_RESUME")
            const suite = yield* prompt.prompt({
              sessionID: session.id,
              parts: [{ type: "text", text: "DEMANDE_SUIVANTE" }],
            })
            expect(suite.parts.some((part) => part.type === "text" && part.text === "REPONSE_APRES_RESUME")).toBe(true)
            expect(suite.info).not.toMatchObject({ summary: true })
            const requetes = (yield* llm.inputs).slice(avant)
            expect(requetes).toHaveLength(1)
            // Rien n'est perdu : le modèle reçoit encore toute la conversation.
            for (const texte of ["PREMIERE_DEMANDE", "PREMIERE_REPONSE", "DEMANDE_SUIVANTE"])
              expect(JSON.stringify(requetes[0])).toContain(texte)
          }),
        { config },
      ),
    30000,
  )
})
