// kua_change: routes propres à Kua ; aucun projet n'est nécessaire.
// - `PUT /kua/jeton` (M4b-1), corps `{"jeton": "..."}` : l'extension y remet le jeton d'accès après le démarrage du moteur.
//   `true`, ou 400 sans détail.
// - `DELETE /kua/jeton` (M6b, « se déconnecter ») : le jeton est oublié, puis le travail en cours arrêté (arret.ts) ;
//   `true` une fois tout arrêté. Rejouable.
// - `PUT /kua/modeles` (M4b-2), corps : la liste traduite par l'extension (liste.ts), pour un moteur parti sans modèle.
//   `true`, et chaque projet relit sa configuration ; `false` si le moteur a déjà ses modèles, que rien ne remplace : un don
//   dont l'extension n'a pas eu la réponse n'est pas une panne ; 400 sans détail ; 409 si une session travaille, dans
//   n'importe quel projet : la relecture arrêterait son travail.
//
// - Une API à part, comme celle des événements : ajoutée à RootHttpApi, elle obligerait les essais de Kilo à la servir.
// - `Authorization` exige le mot de passe du serveur quand il existe ; sans lui, remise et retrait sont refusés ici. La liste
//   REQUIRED_AUTH_PATHS de Kilo ne suffit pas : elle compare le chemin tel qu'écrit, et `/kua/%6Aeton` la contourne.
// - Le corps n'est pas décrit par un schéma : le refus d'un schéma recopie la valeur fautive dans la réponse et dans le
//   journal, et ce serait le jeton.
import { Effect, Layer, Schema } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/unstable/httpapi"
import { ServerAuth } from "@/server/auth"
import { disposeAllInstancesAndEmitGlobalDisposed } from "@/server/global-lifecycle"
import { Authorization, authorizationLayer } from "@/server/routes/instance/httpapi/middleware/authorization"
import { SessionStatus } from "@/session/status"
import { arreterSessions } from "./arret"
import { KuaJeton } from "./jeton"
import { KuaListe } from "./liste"

const JetonApi = HttpApi.make("kua").add(
  HttpApiGroup.make("kua")
    .add(
      HttpApiEndpoint.put("jeton", "/kua/jeton", {
        success: Schema.Boolean,
        error: [HttpApiError.BadRequest, HttpApiError.UnauthorizedNoContent],
      }),
      HttpApiEndpoint.delete("oubli", "/kua/jeton", {
        success: Schema.Boolean,
        error: [HttpApiError.UnauthorizedNoContent],
      }),
      HttpApiEndpoint.put("modeles", "/kua/modeles", {
        success: Schema.Boolean,
        error: [HttpApiError.BadRequest, HttpApiError.UnauthorizedNoContent, HttpApiError.Conflict],
      }),
    )
    .middleware(Authorization),
)

const handlers = HttpApiBuilder.group(JetonApi, "kua", (handlers) =>
  Effect.gen(function* () {
    const acces = yield* ServerAuth.Config
    return handlers
      .handleRaw("jeton", (ctx) =>
        Effect.gen(function* () {
          if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
          const texte = yield* Effect.orDie(ctx.request.text)
          if (!KuaJeton.recevoir(texte)) return yield* new HttpApiError.BadRequest({})
          return HttpServerResponse.jsonUnsafe(true)
        }),
      )
      .handle("oubli", () =>
        Effect.gen(function* () {
          if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
          KuaJeton.oublier()
          yield* arreterSessions
          return true
        }),
      )
      .handleRaw("modeles", (ctx) =>
        Effect.gen(function* () {
          if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
          const liste = KuaListe.lire(yield* Effect.orDie(ctx.request.text))
          if (!liste) return yield* new HttpApiError.BadRequest({})
          // D'un seul tenant : la liste posée, chaque projet la relit, même si l'extension n'attend plus la réponse.
          return yield* Effect.gen(function* () {
            if (KuaListe.pourvue()) return HttpServerResponse.jsonUnsafe(false)
            const occupees = yield* SessionStatus.busyAll()
            if (occupees.size > 0 || !KuaListe.poser(liste)) return yield* new HttpApiError.Conflict({})
            yield* disposeAllInstancesAndEmitGlobalDisposed({ swallowErrors: true })
            return HttpServerResponse.jsonUnsafe(true)
          }).pipe(Effect.uninterruptible)
        }),
      )
  }),
)

export const jetonRoutes = HttpApiBuilder.layer(JetonApi).pipe(
  Layer.provide(handlers),
  Layer.provide(authorizationLayer),
  Layer.provide(ServerAuth.Config.layer),
)
