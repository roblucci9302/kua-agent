// kua_change: route propre à Kua (« Envoyer maintenant ») : `POST /kua/envoyer-maintenant`, dans le projet nommé par
// `x-kilo-directory` ou `?directory=`. Corps, rien d'autre : `{ sessionID, messageID }`. Réponses, en JSON :
// - 200 `{"envoye":true}` : la réponse en cours est arrêtée, le message part ;
// - 200 `{"envoye":false}` : ce message n'est plus, ou pas, le premier en attente. Rien n'est arrêté ;
// - 400 `{"erreur":"demande"}` ; 401, sans corps : le mot de passe du moteur manque.
//
// La réponse arrêtée seulement : la file reste (« Stop » la viderait) et les travaux en arrière-plan continuent.
// API à part, corps lu à la main et mot de passe exigé ici : comme completion-route.ts.
import { Effect, Layer, Schema } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/unstable/httpapi"
import * as Socket from "effect/unstable/socket/Socket"
import z from "zod"
import { EventV2Bridge } from "@/event-v2-bridge"
import { Permission } from "@/permission"
import { ServerAuth } from "@/server/auth"
import { Authorization, authorizationLayer } from "@/server/routes/instance/httpapi/middleware/authorization"
import { InstanceContextMiddleware, instanceContextLayer } from "@/server/routes/instance/httpapi/middleware/instance-context"
import {
  WorkspaceRoutingMiddleware,
  WorkspaceRoutingQuery,
  workspaceRoutingLayer,
} from "@/server/routes/instance/httpapi/middleware/workspace-routing"
import { SessionRunState } from "@/session/run-state"
import { MessageID, SessionID } from "@/session/schema"
import { prendre } from "./envoi-marque"

export const envoyerMaintenant = Effect.fn("KuaEnvoi.maintenant")(function* (
  sessionID: SessionID,
  messageID: MessageID,
) {
  const tours = yield* SessionRunState.Service
  const permissions = yield* Permission.Service
  const events = yield* EventV2Bridge.Service
  const avant = yield* permissions.list()
  // Rien qui attende entre le contrôle et l'arrêt.
  if (!prendre(sessionID, messageID)) return false
  yield* tours.cancel(sessionID, { background: false })
  // Une demande d'accord partie avec le tour n'annonce rien d'elle-même : sa carte resterait à l'écran.
  const restent = new Set((yield* permissions.list()).map((demande) => demande.id))
  for (const demande of avant) {
    if (restent.has(demande.id)) continue
    yield* events.publish(Permission.Event.Replied, {
      sessionID: demande.sessionID,
      requestID: demande.id,
      reply: "reject",
    })
  }
  return true
})

const EnvoiApi = HttpApi.make("kua-envoyer-maintenant").add(
  HttpApiGroup.make("kua-envoyer-maintenant")
    .add(
      HttpApiEndpoint.post("envoyer", "/kua/envoyer-maintenant", {
        query: WorkspaceRoutingQuery,
        success: Schema.Struct({ envoye: Schema.Boolean }),
        error: HttpApiError.UnauthorizedNoContent,
      }),
    )
    .middleware(InstanceContextMiddleware)
    .middleware(WorkspaceRoutingMiddleware)
    .middleware(Authorization),
)

const corps = z.strictObject({
  sessionID: z.string().startsWith("ses").max(100),
  messageID: z.string().startsWith("msg").max(100),
})

function lireCorps(texte: string) {
  try {
    return corps.safeParse(JSON.parse(texte)).data
  } catch {
    return undefined
  }
}

const handlers = HttpApiBuilder.group(EnvoiApi, "kua-envoyer-maintenant", (handlers) =>
  Effect.gen(function* () {
    const acces = yield* ServerAuth.Config
    const tours = yield* SessionRunState.Service
    const permissions = yield* Permission.Service
    const events = yield* EventV2Bridge.Service
    return handlers.handleRaw("envoyer", (ctx) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
        const recu = lireCorps(yield* Effect.orDie(ctx.request.text))
        if (!recu) return HttpServerResponse.jsonUnsafe({ erreur: "demande" }, { status: 400 })
        const envoye = yield* envoyerMaintenant(SessionID.make(recu.sessionID), MessageID.make(recu.messageID)).pipe(
          Effect.provideService(SessionRunState.Service, tours),
          Effect.provideService(Permission.Service, permissions),
          Effect.provideService(EventV2Bridge.Service, events),
        )
        return HttpServerResponse.jsonUnsafe({ envoye })
      }),
    )
  }),
)

export const envoyerMaintenantRoutes = HttpApiBuilder.layer(EnvoiApi).pipe(
  Layer.provide(handlers),
  Layer.provide([
    authorizationLayer,
    workspaceRoutingLayer.pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    instanceContextLayer,
  ]),
  Layer.provide(ServerAuth.Config.layer),
)
