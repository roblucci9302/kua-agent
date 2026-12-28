// kua_change: module de Kua (M12c-2, partie c) : lire une page en suivant ses renvois un par un, chaque site nouveau jugé comme
// une adresse neuve (`pages.ts`). La question se pose hors du délai de la lecture : l'utilisateur prend son temps.
import { Cause, Deferred, Effect, Exit } from "effect"
import { FetchHttpClient, HttpClientResponse } from "effect/unstable/http"
import { normalizeUrls } from "@/kilocode/util/url"
import type * as Tool from "@/tool/tool"
import { accordsDe } from "./bac-clic"
import { accepter, aDemander, conversationDe, lireAdresse } from "./pages"

const RENVOIS_MAX = 10
const RENVOIS = new Set([301, 302, 303, 307, 308])
/** L'utilisateur a dit non, à cette carte même : une règle de l'agent qui demandait n'est pas sa réponse. */
const SON_REFUS = new Set<unknown>(["PermissionRejectedError", "PermissionCorrectedError"])

/** Les cartes en cours, par conversation et par site : des lectures faites à la fois n'en posent qu'une. */
const enCours = new Map<string, Deferred.Deferred<Exit.Exit<void>>>()

const refuseParLui = (cause: Cause.Cause<never>) => {
  const erreur = Cause.squash(cause)
  return typeof erreur === "object" && erreur !== null && "_tag" in erreur && SON_REFUS.has(erreur._tag)
}

interface Etape {
  readonly adresse: URL
  /** L'adresse telle que l'agent l'a écrite : un refus écrit pour elle vaut aussi. */
  readonly ecrite?: string
  readonly depuis?: URL
}

/** La question d'un site inconnu. Seul un clic y répond (`sandboxEscalation`), et seul un clic se retient pour le site. */
const demanderLeSite = Effect.fnUntraced(function* (ctx: Tool.Context, demande: Parameters<Tool.Context["ask"]>[0], adresse: URL) {
  const accords = accordsDe(ctx.extra)
  accords.clic = false
  yield* ctx.ask({
    ...demande,
    always: [],
    metadata: { ...demande.metadata, siteInconnu: true, sandboxEscalation: true },
  })
  // Permise par une règle précise, la page part ; le reste du site, que la règle ne nomme peut-être pas, reste inconnu.
  if (accords.clic) accepter(adresse, conversationDe(ctx))
})

const demander = Effect.fn("KuaPages.demander")(function* (
  ctx: Tool.Context,
  { adresse, ecrite, depuis }: Etape,
  details: Readonly<Record<string, unknown>>,
) {
  const conversation = conversationDe(ctx)
  const demande = {
    permission: "webfetch",
    patterns: [...new Set([...(ecrite ? [ecrite] : []), adresse.href])],
    always: ["*"],
    metadata: { ...details, url: adresse.href },
  }
  const cle = `${conversation} ${adresse.origin}`
  while (aDemander(adresse, conversation, depuis)) {
    const autre = enCours.get(cle)
    if (!autre) {
      const mienne = Deferred.makeUnsafe<Exit.Exit<void>>()
      enCours.set(cle, mienne)
      return yield* demanderLeSite(ctx, demande, adresse).pipe(
        Effect.onExit((issue) =>
          Effect.suspend(() => {
            enCours.delete(cle)
            return Effect.asVoid(Deferred.succeed(mienne, issue))
          }),
        ),
      )
    }
    const issue = yield* Deferred.await(autre)
    if (Exit.isFailure(issue) && refuseParLui(issue.cause)) return yield* Effect.failCause(issue.cause)
  }
  // Site connu : les réglages de l'utilisateur, tels quels.
  yield* ctx.ask(demande)
})

/** L'adresse écrite par l'agent, si elle diffère de la vraie et mène bien au même endroit. */
function ecriteAutrement(texte: string, adresse: URL) {
  const ecrite = normalizeUrls(texte)
  if (ecrite === adresse.href || !URL.canParse(ecrite)) return undefined
  return lireAdresse(ecrite).href === adresse.href ? ecrite : undefined
}

export const lirePage = Effect.fn("KuaPages.lirePage")(function* <E, R>(
  ctx: Tool.Context,
  lecture: {
    readonly url: string
    readonly delai: number
    readonly details: Readonly<Record<string, unknown>>
    /** Une seule demande : le client ne suit aucun renvoi de lui-même. */
    readonly envoyer: (url: string) => Effect.Effect<HttpClientResponse.HttpClientResponse, E, R>
  },
) {
  const depart = lireAdresse(lecture.url)
  let etape: Etape = { adresse: depart, ecrite: ecriteAutrement(lecture.url, depart) }
  let reste = lecture.delai
  for (let renvois = 0; renvois <= RENVOIS_MAX; renvois++) {
    yield* demander(ctx, etape, lecture.details)
    const debut = Date.now()
    const reponse = yield* lecture.envoyer(etape.adresse.href).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.timeoutOrElse({
        duration: Math.max(reste, 1),
        orElse: () => Effect.die(new Error("Request timed out")),
      }),
    )
    reste -= Date.now() - debut
    const vers = RENVOIS.has(reponse.status) ? reponse.headers["location"] : undefined
    if (!vers) {
      return { reponse: yield* HttpClientResponse.filterStatusOk(reponse), url: renvois === 0 ? lecture.url : etape.adresse.href }
    }
    etape = { adresse: lireAdresse(vers, etape.adresse), depuis: etape.adresse }
  }
  return yield* Effect.die(new Error("Too many redirects"))
})
