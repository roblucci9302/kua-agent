// kua_change: route propre à Kua (« la complétion pendant la frappe ») : `POST /kua/completion`, dans le projet nommé par
// `x-kilo-directory` ou `?directory=`. Corps, rien d'autre : `modele` (`kua/<fournisseur>/<modèle>`), `chemin` (relatif au
// projet), `langue`, `debut`, `fin`. Réponses, en JSON :
// - 200 `{"texte"}` : à insérer au curseur ; vide, rien à proposer. Rien n'est parti non plus si le curseur touche une clé ;
// - 200 `{"texte":"","pasLu":true}` : les fichiers de secrets du projet n'ont pas pu être lus, ou pas à temps. Rien n'est parti,
//   et la même demande peut revenir. Tant qu'aucune lecture n'a réussi, chaque demande l'attend, 2 s au plus ; ensuite, plus aucune ;
// - 400 `{"erreur":"demande"}`, 403 `{"erreur":"secrets"}` (fichier de secrets, ou chemin hors du projet),
//   422 `{"erreur":"modele"}` (hors de Kua, inconnu, ou réflexion qui ne se coupe pas), 503 `{"erreur":"acces"}` (pas de
//   jeton) : rien n'est parti ;
// - 502 `{"erreur":"fournisseur","statut"}` : le statut rendu par notre serveur (402, 424, 429, 5xx…), `null` sans réponse
//   lisible ; 401, sans corps : le mot de passe du moteur manque.
//
// - API à part, corps lu à la main et mot de passe exigé ici : pour les raisons dites dans jeton-route.ts.
// - L'erreur d'un SDK porte la demande entière, donc le code de l'utilisateur : `lireEchec` n'en garde que le statut.
// - Une demande partie va au bout, même si l'éditeur n'attend plus : coupée, elle serait comptée au prix fort.
//   Sans réponse après `ATTENTE_MAX_MS`, elle est abandonnée quand même : elle tiendrait sinon sa place chez l'éditeur.
// - Elle dit à notre serveur qu'elle est une complétion (`ANNONCE`) : il lui tient une limite et des places à part de celles de
//   l'agent. Seule cette route le dit ; le serveur vérifie la forme de la demande et ne transmet pas l'annonce au fabricant.
// - Les clés écrites dans le fichier sont masquées avant `preparer` (completion-cles.ts), qui ne voit jamais le texte reçu.
import { APICallError, generateText } from "ai"
import type { LanguageModelV3 } from "@ai-sdk/provider"
import { Effect, Layer, Schema } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/unstable/httpapi"
import * as Socket from "effect/unstable/socket/Socket"
import z from "zod"
import { EffectBridge } from "@/effect/bridge"
import { InstanceState } from "@/effect/instance-state"
import { Provider } from "@/provider/provider"
import { ProviderTransform } from "@/provider/transform"
import { ServerAuth } from "@/server/auth"
import { Authorization, authorizationLayer } from "@/server/routes/instance/httpapi/middleware/authorization"
import { InstanceContextMiddleware, instanceContextLayer } from "@/server/routes/instance/httpapi/middleware/instance-context"
import {
  WorkspaceRoutingMiddleware,
  WorkspaceRoutingQuery,
  workspaceRoutingLayer,
} from "@/server/routes/instance/httpapi/middleware/workspace-routing"
import { JETONS_MAX, nettoyer, preparer } from "./completion"
import type { Demande } from "./completion"
import { montreLaMarque, sansLesCles } from "./completion-cles"
import { FOURNISSEUR, RefusAcces } from "./jeton"
import { estCheminDeSecrets } from "./secrets"
import { porteDeLaFrappe } from "./secrets-projet"

const CompletionApi = HttpApi.make("kua-completion").add(
  HttpApiGroup.make("kua-completion")
    .add(
      HttpApiEndpoint.post("completer", "/kua/completion", {
        query: WorkspaceRoutingQuery,
        success: Schema.Struct({ texte: Schema.String, pasLu: Schema.optional(Schema.Boolean) }),
        error: HttpApiError.UnauthorizedNoContent,
      }),
    )
    .middleware(InstanceContextMiddleware)
    .middleware(WorkspaceRoutingMiddleware)
    .middleware(Authorization),
)

/** Un fichier entier passe, il est coupé ensuite ; au-delà, ce n'est pas une demande de l'éditeur. */
const CORPS_MAX = 4_000_000
const corps = z.strictObject({
  modele: z.string().max(300),
  chemin: z.string().max(4_096),
  langue: z.string().regex(/^[\w+#.-]{1,64}$/),
  debut: z.string(),
  fin: z.string(),
})

function lireCorps(texte: string) {
  if (texte.length > CORPS_MAX) return undefined
  try {
    return corps.safeParse(JSON.parse(texte)).data
  } catch {
    return undefined
  }
}

/** Lue par la passerelle (kua/passerelle/acces.ts). */
const ANNONCE = { "x-kua-usage": "completion" }
const COUPEE = "none"
/** L'éditeur ne montre plus rien après 2 s : au-delà, la demande ne sert plus qu'à finir. */
const ATTENTE_MAX_MS = 10_000

/** Les réglages de ce modèle, sans réflexion ; `undefined` si Kua ne le sert pas ou si elle ne se coupe pas. */
function reglagesDe(modele: Provider.Model) {
  const coupee = modele.variants?.[COUPEE]
  if (modele.providerID !== FOURNISSEUR || (modele.capabilities.reasoning && !coupee)) return undefined
  // Cette seule variante, ou aucune : `smallOptions` prend la première, et un projet peut en ajouter devant.
  const variants: NonNullable<Provider.Model["variants"]> = coupee ? { [COUPEE]: coupee } : {}
  return ProviderTransform.providerOptions(modele, ProviderTransform.smallOptions({ ...modele, variants }))
}

export type Echec = { erreur: "acces" } | { erreur: "fournisseur"; statut: number | null }
const CAUSES_MAX = 5

/** Aussi pour `commande-terminal-route.ts`. */
export function lireEchec(erreur: unknown, rang = 0): Echec {
  if (erreur instanceof RefusAcces) return { erreur: "acces" }
  if (!(erreur instanceof Error) || rang > CAUSES_MAX) return { erreur: "fournisseur", statut: null }
  // Sous 400, une réponse illisible : ce statut-là dirait que tout va bien.
  if (APICallError.isInstance(erreur) && erreur.statusCode !== undefined && erreur.statusCode >= 400)
    return { erreur: "fournisseur", statut: erreur.statusCode }
  return lireEchec(erreur.cause, rang + 1)
}

const RIEN = { texte: "" }
const PAS_LU = { ...RIEN, pasLu: true }

async function demander(
  modele: Provider.Model,
  langage: LanguageModelV3,
  reglages: ReturnType<typeof ProviderTransform.providerOptions>,
  demande: Demande,
): Promise<{ texte: string } | Echec> {
  try {
    const { text, finishReason } = await generateText({
      model: langage,
      system: demande.consigne,
      messages: [{ role: "user", content: demande.message }],
      temperature: modele.capabilities.temperature ? 0 : undefined,
      maxOutputTokens: JETONS_MAX,
      maxRetries: 0,
      headers: ANNONCE,
      abortSignal: AbortSignal.timeout(ATTENTE_MAX_MS),
      providerOptions: reglages,
    })
    if (montreLaMarque(text)) return RIEN
    return { texte: nettoyer(text, { ...demande, coupee: finishReason === "length" }) }
  } catch (erreur) {
    return lireEchec(erreur)
  }
}

const STATUTS = { demande: 400, secrets: 403, modele: 422, acces: 503, fournisseur: 502 } as const
const refuser = (refus: Echec | { erreur: "demande" | "secrets" | "modele" }) =>
  HttpServerResponse.jsonUnsafe(refus, { status: STATUTS[refus.erreur] })

const handlers = HttpApiBuilder.group(CompletionApi, "kua-completion", (handlers) =>
  Effect.gen(function* () {
    const acces = yield* ServerAuth.Config
    const fournisseurs = yield* Provider.Service
    return handlers.handleRaw("completer", (ctx) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
        const recu = lireCorps(yield* Effect.orDie(ctx.request.text))
        if (!recu) return refuser({ erreur: "demande" })
        if (estCheminDeSecrets(recu.chemin)) return refuser({ erreur: "secrets" })

        const { providerID, modelID } = Provider.parseModel(recu.modele)
        if (providerID !== FOURNISSEUR) return refuser({ erreur: "modele" })
        const modele = yield* fournisseurs
          .getModel(providerID, modelID)
          .pipe(Effect.catch(() => Effect.succeed(undefined)))
        const reglages = modele && reglagesDe(modele)
        if (!modele || !reglages) return refuser({ erreur: "modele" })
        const langage = yield* fournisseurs.getLanguage(modele).pipe(Effect.catch(() => Effect.succeed(undefined)))
        if (!langage) return refuser({ erreur: "modele" })

        const { directory } = yield* InstanceState.context
        const connues = yield* Effect.promise(() => porteDeLaFrappe(directory))
        if (!connues) return HttpServerResponse.jsonUnsafe(PAS_LU)
        const montre = sansLesCles(recu, connues)
        if (!montre) return HttpServerResponse.jsonUnsafe(RIEN)

        const demande = preparer({ ...recu, ...montre })
        const rendu = yield* EffectBridge.fromPromise(() => demander(modele, langage, reglages, demande))
        if ("texte" in rendu) return HttpServerResponse.jsonUnsafe(rendu)
        yield* Effect.logWarning("complétion sans réponse", rendu)
        return refuser(rendu)
      }),
    )
  }),
)

export const completionRoutes = HttpApiBuilder.layer(CompletionApi).pipe(
  Layer.provide(handlers),
  Layer.provide([
    authorizationLayer,
    workspaceRoutingLayer.pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    instanceContextLayer,
  ]),
  Layer.provide(ServerAuth.Config.layer),
)
