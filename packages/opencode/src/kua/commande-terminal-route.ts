// kua_change: route propre à Kua (« une phrase donne une commande posée dans le terminal ») : `POST /kua/commande-terminal`, dans
// le projet nommé par `x-kilo-directory` ou `?directory=`. Corps, rien d'autre : `phrase`, `systeme` et `shell` (deux noms).
// Réponses, en JSON :
// - 200 `{"commande"}` : une ligne, que l'extension rejuge avant de la poser. Rien n'est lancé, ni ici ni là-bas ;
// - 400 `{"erreur":"demande"}` ; 401, sans corps : le mot de passe du moteur manque ;
// - 422 `{"erreur":"commande"}` : deux réponses de l'IA impossibles à poser ; `{"erreur":"modele"}` : aucun modèle utilisable ;
// - 503 `{"erreur":"secrets"}` : les fichiers de secrets du projet n'ont pas pu être lus, rien n'est parti ;
// - 502 `{"erreur":"fournisseur","statut"}` et 503 `{"erreur":"acces"}` : comme `POST /kua/completion`.
//
// - API à part, corps lu à la main et mot de passe exigé ici : comme completion-route.ts.
// - L'IA rapide, sinon celle choisie, sans aucun outil (comme kilocode/enhance-prompt.ts). Deux demandes au plus.
// - Les clés que leur forme trahit et les valeurs des fichiers de secrets du projet sont masquées avant de partir.
// - Quand le client coupe, la demande en cours est coupée. La phrase et la commande ne vont dans aucun journal.
import { generateText } from "ai"
import type { LanguageModelV3 } from "@ai-sdk/provider"
import { Effect, Layer, Schema } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/unstable/httpapi"
import * as Socket from "effect/unstable/socket/Socket"
import { mergeDeep } from "remeda"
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
import { consigneTerminal, deballer, messageTerminal, raisonDuRefus } from "./commande-terminal"
import { texteSansLesCles } from "./completion-cles"
import { lireEchec, type Echec } from "./completion-route"
import { porteDeLaFrappe } from "./secrets-projet"

const TerminalApi = HttpApi.make("kua-commande-terminal").add(
  HttpApiGroup.make("kua-commande-terminal")
    .add(
      HttpApiEndpoint.post("demander", "/kua/commande-terminal", {
        query: WorkspaceRoutingQuery,
        success: Schema.Struct({ commande: Schema.String }),
        error: HttpApiError.UnauthorizedNoContent,
      }),
    )
    .middleware(InstanceContextMiddleware)
    .middleware(WorkspaceRoutingMiddleware)
    .middleware(Authorization),
)

const CORPS_MAX = 16_384
/** La même borne que la saisie (packages/kilo-vscode/src/kua/commande-terminal.ts). */
const PHRASE_MAX = 2_000
/** Un nom de système ou de shell : il entre dans la consigne, et ne peut pas en écrire une. */
const NOM = /^[\w+-]{1,64}$/
const corps = z.strictObject({
  phrase: z.string().trim().min(1).max(PHRASE_MAX),
  systeme: z.string().regex(NOM),
  shell: z.string().regex(NOM),
})
type Demande = z.infer<typeof corps>

function lireCorps(texte: string) {
  if (texte.length > CORPS_MAX) return undefined
  try {
    return corps.safeParse(JSON.parse(texte)).data
  } catch {
    return undefined
  }
}

/** Les deux demandes comprises ; l'extension attend un peu plus. */
const ATTENTE_MAX_MS = 30_000
const DEMANDES_MAX = 2
/** De quoi réfléchir un peu, sans payer une réponse sans fin. */
const JETONS_MAX = 4_000

async function demander(
  modele: Provider.Model,
  langage: LanguageModelV3,
  demande: Demande,
  client: AbortSignal,
): Promise<{ commande: string } | { erreur: "commande" } | Echec> {
  const abortSignal = AbortSignal.any([client, AbortSignal.timeout(ATTENTE_MAX_MS)])
  let refusee: string | undefined
  try {
    for (let tour = 0; tour < DEMANDES_MAX; tour++) {
      const { text } = await generateText({
        model: langage,
        system: consigneTerminal(demande.systeme, demande.shell),
        messages: [{ role: "user", content: messageTerminal(demande.phrase, refusee) }],
        temperature: modele.capabilities.temperature ? 0 : undefined,
        maxOutputTokens: JETONS_MAX,
        maxRetries: 0,
        abortSignal,
        providerOptions: ProviderTransform.providerOptions(
          modele,
          mergeDeep(ProviderTransform.smallOptions(modele), modele.options),
        ),
      })
      const commande = deballer(text)
      refusee = raisonDuRefus(commande)
      if (refusee === undefined) return { commande }
    }
    return { erreur: "commande" }
  } catch (erreur) {
    return lireEchec(erreur)
  }
}

const STATUTS = { demande: 400, commande: 422, modele: 422, secrets: 503, acces: 503, fournisseur: 502 } as const
const refuser = (refus: Echec | { erreur: "demande" | "commande" | "modele" | "secrets" }) =>
  HttpServerResponse.jsonUnsafe(refus, { status: STATUTS[refus.erreur] })

const handlers = HttpApiBuilder.group(TerminalApi, "kua-commande-terminal", (handlers) =>
  Effect.gen(function* () {
    const acces = yield* ServerAuth.Config
    const fournisseurs = yield* Provider.Service

    /** L'IA rapide, sinon celle choisie ; `undefined` si aucune ne répond à l'appel. */
    const choisir = Effect.gen(function* () {
      const choisie = yield* fournisseurs.defaultModel()
      const modele =
        (yield* fournisseurs.getSmallModel(choisie.providerID)) ??
        (yield* fournisseurs.getModel(choisie.providerID, choisie.modelID))
      return { modele, langage: yield* fournisseurs.getLanguage(modele) }
    }).pipe(Effect.catch(() => Effect.succeed(undefined)))

    return handlers.handleRaw("demander", (ctx) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
        const recu = lireCorps(yield* Effect.orDie(ctx.request.text))
        if (!recu) return refuser({ erreur: "demande" })

        const { directory } = yield* InstanceState.context
        const connues = yield* Effect.promise(() => porteDeLaFrappe(directory))
        if (!connues) return refuser({ erreur: "secrets" })
        const demande = { ...recu, phrase: texteSansLesCles(recu.phrase, connues) }

        const ia = yield* choisir
        if (!ia) return refuser({ erreur: "modele" })
        // `client` : abandonné quand l'extension raccroche, car le serveur interrompt alors cette demande.
        const lancer = EffectBridge.bind(demander)
        const rendu = yield* Effect.promise((client) => lancer(ia.modele, ia.langage, demande, client))
        if ("commande" in rendu) return HttpServerResponse.jsonUnsafe(rendu)
        yield* Effect.logWarning("commande de terminal sans réponse", rendu)
        return refuser(rendu)
      }),
    )
  }),
)

export const commandeTerminalRoutes = HttpApiBuilder.layer(TerminalApi).pipe(
  Layer.provide(handlers),
  Layer.provide([
    authorizationLayer,
    workspaceRoutingLayer.pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    instanceContextLayer,
  ]),
  Layer.provide(ServerAuth.Config.layer),
)
