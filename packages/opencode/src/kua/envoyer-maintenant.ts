// kua_change: route propre à Kua (« Envoyer maintenant ») : `POST /kua/envoyer-maintenant`, dans le projet nommé par
// `x-kilo-directory` ou `?directory=`. Corps, rien d'autre : `{ sessionID, messageID }`. Réponses, en JSON :
// - 200 `{"envoye":true}` : la réponse en cours est arrêtée, le message part ;
// - 200 `{"envoye":false}` : ce message n'est plus, ou pas, le premier en attente, ou rien ne tourne. Rien n'est arrêté ;
// - 400 `{"erreur":"demande"}` ; 401, sans corps : le mot de passe du moteur manque.
//
// La réponse arrêtée seulement : la file reste (« Stop » la viderait) et les travaux en arrière-plan continuent.
// API à part, corps lu à la main et mot de passe exigé ici : comme completion-route.ts.
import { Effect, Exit, Layer, Schema } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/unstable/httpapi"
import * as Socket from "effect/unstable/socket/Socket"
import z from "zod"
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
  // Sans réponse en marche, il n'y a rien à arrêter : marquer ce tour ferait refuser les clics suivants.
  if (Exit.isSuccess(yield* Effect.exit(tours.assertNotBusy(sessionID)))) return false
  // Rien qui attende entre le contrôle et l'arrêt. Les demandes d'accord du tour se ferment avec lui (accord-coupe.ts).
  if (!prendre(sessionID, messageID)) return false
  yield* tours.cancel(sessionID, { background: false })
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
    return handlers.handleRaw("envoyer", (ctx) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
        const recu = lireCorps(yield* Effect.orDie(ctx.request.text))
        if (!recu) return HttpServerResponse.jsonUnsafe({ erreur: "demande" }, { status: 400 })
        const envoye = yield* envoyerMaintenant(SessionID.make(recu.sessionID), MessageID.make(recu.messageID)).pipe(
          Effect.provideService(SessionRunState.Service, tours),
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
