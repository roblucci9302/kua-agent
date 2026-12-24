// kua_change: route propre à Kua (M4b-1) : `PUT /kua/jeton`, corps `{"jeton": "..."}`. Répond `true`, ou 400 sans détail.
import { Effect } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApiBuilder, HttpApiError } from "effect/unstable/httpapi"
import { RootHttpApi } from "@/server/routes/instance/httpapi/api"
import { KuaJeton } from "./jeton"

export const jetonHandlers = HttpApiBuilder.group(RootHttpApi, "kua", (handlers) =>
  handlers.handleRaw("jeton", (ctx) =>
    Effect.gen(function* () {
      const texte = yield* Effect.orDie(ctx.request.text)
      if (!KuaJeton.recevoir(texte)) return yield* new HttpApiError.BadRequest({})
      return HttpServerResponse.jsonUnsafe(true)
    }),
  ),
)
