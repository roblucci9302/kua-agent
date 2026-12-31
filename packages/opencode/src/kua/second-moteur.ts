// kua_change: module de Kua : le second moteur de Kilo (`/api/session/…`) est fermé.
//
// Il lance ses propres modèles et ses propres outils sans lire les droits d'une conversation : ni la marque d'une annexe
// (`annexe.ts`), ni les autres protections de Kua. Kua ne s'en sert pas. Ses conversations se lisent, rien ne s'y lance ni ne
// s'y change ; le reste de `/api` (terminaux, permissions…) ne change pas. Jugé sur la route trouvée, jamais sur l'adresse
// écrite, et après le mot de passe. Essais : `test/kua/second-moteur.test.ts`.
import { Effect, Layer } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { Authorization } from "@opencode-ai/server/middleware/authorization"

const CONVERSATIONS = "/api/session"

const ferme = ({ method, path }: { readonly method: string; readonly path: string }) =>
  method !== "GET" && (path === CONVERSATIONS || path.startsWith(`${CONVERSATIONS}/`))

const refus = Effect.sync(() => HttpServerResponse.jsonUnsafe({ erreur: "ferme" }, { status: 403 }))

/** Se pose sur la garde du mot de passe, que toute route de `/api` traverse. */
export const secondMoteurFerme = Layer.effect(
  Authorization,
  Effect.map(Authorization, (autoriser) =>
    Authorization.of((suite, options) => autoriser(ferme(options.endpoint) ? refus : suite, options)),
  ),
)
