// kua_change: route propre à Kua (M4b-1) : `PUT /kua/jeton`, corps `{"jeton": "..."}` ; `true`, ou 400 sans détail.
// L'extension y remet le jeton d'accès après le démarrage du moteur ; aucun projet n'est nécessaire.
//
// - Une API à part, comme celle des événements : ajoutée à RootHttpApi, elle obligerait les essais de Kilo à la servir.
// - `Authorization` exige le mot de passe du serveur quand il existe ; sans lui, la remise est refusée ici. La liste
//   REQUIRED_AUTH_PATHS de Kilo ne suffit pas : elle compare le chemin tel qu'écrit, et `/kua/%6Aeton` la contourne.
// - Le corps n'est pas décrit par un schéma : le refus d'un schéma recopie la valeur fautive dans la réponse et dans le
//   journal, et ce serait le jeton.
import { Effect, Layer, Schema } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/unstable/httpapi"
import { ServerAuth } from "@/server/auth"
import { Authorization, authorizationLayer } from "@/server/routes/instance/httpapi/middleware/authorization"
import { KuaJeton } from "./jeton"

const JetonApi = HttpApi.make("kua").add(
  HttpApiGroup.make("kua")
    .add(
      HttpApiEndpoint.put("jeton", "/kua/jeton", {
        success: Schema.Boolean,
        error: [HttpApiError.BadRequest, HttpApiError.UnauthorizedNoContent],
      }),
    )
    .middleware(Authorization),
)

const handlers = HttpApiBuilder.group(JetonApi, "kua", (handlers) =>
  Effect.gen(function* () {
    const acces = yield* ServerAuth.Config
    return handlers.handleRaw("jeton", (ctx) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
        const texte = yield* Effect.orDie(ctx.request.text)
        if (!KuaJeton.recevoir(texte)) return yield* new HttpApiError.BadRequest({})
        return HttpServerResponse.jsonUnsafe(true)
      }),
    )
  }),
)

export const jetonRoutes = HttpApiBuilder.layer(JetonApi).pipe(
  Layer.provide(handlers),
  Layer.provide(authorizationLayer),
  Layer.provide(ServerAuth.Config.layer),
)
