// kua_change: route propre à Kua : retrouver une conversation par ce qui s'y est dit. `POST /kua/recherche-conversations`, dans
// le dossier nommé par `x-kilo-directory` ou `?directory=`. Corps, rien d'autre : `{ requete }` (256 signes, 12 mots au plus).
// Réponses, en JSON : 200 `{ resultats: [{ id, titre, extrait }], partiel? }`, 50 au plus, les meilleurs d'abord ; 400
// `{"erreur":"demande"}` ; 401, sans corps : le mot de passe du moteur manque.
//
// La casse et les accents ne comptent pas. `extrait` est vide quand seul le titre répond.
//
// Périmètre, celui que l'historique liste pour ce dossier : les conversations dont le dossier est exactement celui-là,
// archivées comprises, sans les sous-agents. La recherche elle-même est celle de l'outil de rappel (`RecallSearch`).
// API à part, corps lu à la main et mot de passe exigé ici : comme completion-route.ts.
import { Database } from "@opencode-ai/core/database/database"
import { SessionTable } from "@opencode-ai/core/session/sql"
import { and, eq, isNull } from "drizzle-orm"
import { Effect, Layer, Schema } from "effect"
import { HttpServerResponse } from "effect/unstable/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/unstable/httpapi"
import * as Socket from "effect/unstable/socket/Socket"
import z from "zod"
import { InstanceState } from "@/effect/instance-state"
import { RecallSearch } from "@/kilocode/session/recall-search"
import { ServerAuth } from "@/server/auth"
import { Authorization, authorizationLayer } from "@/server/routes/instance/httpapi/middleware/authorization"
import { InstanceContextMiddleware, instanceContextLayer } from "@/server/routes/instance/httpapi/middleware/instance-context"
import {
  WorkspaceRoutingMiddleware,
  WorkspaceRoutingQuery,
  workspaceRoutingLayer,
} from "@/server/routes/instance/httpapi/middleware/workspace-routing"
import { Filesystem } from "@/util/filesystem"

const RechercheApi = HttpApi.make("kua-recherche-conversations").add(
  HttpApiGroup.make("kua-recherche-conversations")
    .add(
      HttpApiEndpoint.post("chercher", "/kua/recherche-conversations", {
        query: WorkspaceRoutingQuery,
        success: Schema.Struct({
          resultats: Schema.Array(Schema.Struct({ id: Schema.String, titre: Schema.String, extrait: Schema.String })),
          partiel: Schema.optional(Schema.Boolean),
        }),
        error: HttpApiError.UnauthorizedNoContent,
      }),
    )
    .middleware(InstanceContextMiddleware)
    .middleware(WorkspaceRoutingMiddleware)
    .middleware(Authorization),
)

/** Les bornes de `RecallSearch`, qui lève au-delà. */
const SIGNES_MAX = 256
const MOTS_MAX = 12
const CORPS_MAX = 4_096
const RESULTATS_MAX = 50
const EXTRAIT_MAX = 160
const AVANT_LE_MOT = 60
const SUITE = "..."

const corps = z.strictObject({
  requete: z
    .string()
    .trim()
    .min(1)
    .max(SIGNES_MAX)
    .refine((requete) => requete.split(/\s+/).length <= MOTS_MAX),
})

function lireCorps(texte: string) {
  if (texte.length > CORPS_MAX) return undefined
  try {
    return corps.safeParse(JSON.parse(texte)).data
  } catch {
    return undefined
  }
}

/** La place, dans `texte`, de chaque mot trouvé sans égard à la casse ni aux accents. */
function places(texte: string, requete: string): number[] {
  let plie = ""
  const origine: number[] = []
  let place = 0
  // Signe par signe : le pliage change les longueurs, on garde d'où vient chaque signe plié.
  for (const signe of texte) {
    const rendu = RecallSearch.sansAccents(signe)
    for (let rang = 0; rang < rendu.length; rang++) origine.push(place)
    plie += rendu
    place += signe.length
  }
  return requete
    .split(/\s+/)
    .map((mot) => RecallSearch.sansAccents(mot))
    .flatMap((mot) => (mot && plie.includes(mot) ? [origine[plie.indexOf(mot)] ?? 0] : []))
}

/** Sur une ligne, `EXTRAIT_MAX` signes au plus, le premier mot trouvé près du début. */
export function couper(texte: string, requete: string): string {
  const plat = texte.replace(/\s+/g, " ").trim()
  if (plat.length <= EXTRAIT_MAX) return plat
  const trouvees = places(plat, requete)
  const taille = EXTRAIT_MAX - 2 * SUITE.length
  const vise = trouvees.length ? Math.min(...trouvees) - AVANT_LE_MOT : 0
  const debut = Math.max(0, Math.min(vise, plat.length - taille))
  // Une moitié de signe au bord de la coupe s'enlève.
  const morceau = plat.slice(debut, debut + taille).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "")
  return `${debut > 0 ? SUITE : ""}${morceau.trim()}${debut + taille < plat.length ? SUITE : ""}`
}

const handlers = HttpApiBuilder.group(RechercheApi, "kua-recherche-conversations", (handlers) =>
  Effect.gen(function* () {
    const acces = yield* ServerAuth.Config
    const base = yield* Database.Service
    return handlers.handleRaw("chercher", (ctx) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(acces)) return yield* new HttpApiError.Unauthorized({})
        const recu = lireCorps(yield* Effect.orDie(ctx.request.text))
        if (!recu) return HttpServerResponse.jsonUnsafe({ erreur: "demande" }, { status: 400 })

        const { directory, project } = yield* InstanceState.context
        const listees = yield* base.db
          .select({ id: SessionTable.id })
          .from(SessionTable)
          .where(and(eq(SessionTable.directory, Filesystem.resolve(directory)), isNull(SessionTable.parent_id)))
          .all()
          .pipe(Effect.orDie)
        const trouve = yield* RecallSearch.search({
          query: recu.requete,
          projectID: project.id,
          directories: [directory],
          sessions: new Set(listees.map((ligne) => ligne.id)),
          limit: RESULTATS_MAX,
          sansAccents: true,
        }).pipe(Effect.provideService(Database.Service, base), Effect.orDie)

        const resultats = trouve.results.map(({ id, title, matches: [passage] }) => ({
          id,
          titre: title,
          extrait: passage ? couper(passage.text, recu.requete) : "",
        }))
        return HttpServerResponse.jsonUnsafe({ resultats, ...(trouve.partial ? { partiel: true } : {}) })
      }),
    )
  }),
)

export const rechercheConversationsRoutes = HttpApiBuilder.layer(RechercheApi).pipe(
  Layer.provide(handlers),
  Layer.provide([
    authorizationLayer,
    workspaceRoutingLayer.pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    instanceContextLayer,
  ]),
  Layer.provide(ServerAuth.Config.layer),
)
