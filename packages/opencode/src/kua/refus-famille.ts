// kua_change: module de Kua. Un refus sans message, donné d'un clic, vaut Stop pour toute la famille (décision 33) :
// l'agent refusé, celui qui l'a envoyé, ses frères, à toute profondeur. L'arrêt est celui de Stop (`SessionPrompt.cancel`
// depuis la conversation que l'utilisateur a ouverte) : mission en pause, réveils sans effet, jusqu'au prochain message.
//
// L'ordre, tenu par des faits et jamais par une durée :
//   1. la réponse à la carte (`Permission.reply`) note l'outil refusé, puis pose la pause sur toute la famille AVANT que
//      l'agent n'apprenne le refus : un message écrit juste après attend la fin de l'arrêt, puis part ;
//   2. l'agent refusé range le refus dans son fil et finit son tour de lui-même (`session/processor.ts`) : son fil dit le
//      refus, jamais « interrompu », et rien n'attend sa propre fin ;
//   3. ce tour fini, tout le reste est arrêté, et les cartes encore ouvertes dans la famille se ferment.
//
// Ne sont pas concernés : un refus avec un message, une réponse automatique (`interactive` absent : `kilo run`, réglages
// enregistrés pendant qu'une carte est ouverte), une règle qui interdit, `experimental.continue_loop_on_deny`.
import { PermissionV1 } from "@opencode-ai/core/v1/permission"
import type { EventV2 } from "@opencode-ai/core/event"
import { Deferred, Effect, type Scope } from "effect"
import type { Config } from "@/config/config"
import type { Permission } from "@/permission"
import type { SessionID } from "@/session/schema"
import type { Session } from "@/session/session"
import { racine } from "./pages"

/** Un tour en marche : sa fin, et les outils refusés d'un clic dont le refus n'est pas encore rangé dans le fil. */
interface Tour {
  readonly fin: Deferred.Deferred<void>
  readonly refuses: Set<string>
}

const MARQUE = "kuaArreteLaFamille"
const tours = new Map<string, Set<Tour>>()
const cle = (messageID: string, callID: string) => `${messageID}/${callID}`

/** Suit `travail`, un tour de cette conversation, du début à la fin. */
export const pendant =
  (sessionID: SessionID) =>
  <A, E, R>(travail: Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const tour: Tour = { fin: Deferred.makeUnsafe<void>(), refuses: new Set() }
        tours.set(sessionID, (tours.get(sessionID) ?? new Set<Tour>()).add(tour))
        return tour
      }),
      () => travail,
      (tour) =>
        Effect.suspend(() => {
          const ici = tours.get(sessionID)
          ici?.delete(tour)
          if (ici?.size === 0) tours.delete(sessionID)
          return Deferred.succeed(tour.fin, undefined).pipe(Effect.asVoid)
        }),
    )

const finDuTour = (sessionID: SessionID) =>
  Effect.suspend(() => {
    const ici = [...(tours.get(sessionID) ?? [])]
    return Effect.forEach(ici, (tour) => Deferred.await(tour.fin), { discard: true })
  })

/**
 * La réponse à `carte` arrête-t-elle la famille ? Si oui, note les outils refusés, ceux des autres cartes de la même
 * conversation compris (le moteur les refuse avec elle), et rend de quoi marquer l'annonce de cette réponse.
 */
export function noter(
  reponse: Permission.ReplyInput,
  carte: Permission.Request,
  ouvertes: Iterable<{ readonly info: Permission.Request }>,
): EventV2.PublishOptions | undefined {
  if (reponse.reply !== "reject" || reponse.interactive !== true || reponse.message) return
  const ici = tours.get(carte.sessionID)
  if (!ici) return
  const avecElle = Array.from(ouvertes, ({ info }) => info).filter((info) => info.sessionID === carte.sessionID)
  for (const { tool } of [carte, ...avecElle]) {
    if (tool) for (const tour of ici) tour.refuses.add(cle(tool.messageID, tool.callID))
  }
  return { metadata: { [MARQUE]: true } }
}

/** Cet outil est fini : vrai s'il l'est après un refus d'un clic. */
export function regler(sessionID: SessionID, messageID: string, callID: string) {
  return [...(tours.get(sessionID) ?? [])].filter((tour) => tour.refuses.delete(cle(messageID, callID))).length > 0
}

/** Ne reste-t-il que des outils que l'utilisateur n'a pas refusés ? Un refus encore en route, lui, se range d'abord. */
export function resteUnOutil(sessionID: SessionID, messageID: string, callIDs: string[]) {
  const ici = [...(tours.get(sessionID) ?? [])]
  return callIDs.length > 0 && !callIDs.some((callID) => ici.some((tour) => tour.refuses.has(cle(messageID, callID))))
}

export type Arret = (id: SessionID, travail: Effect.Effect<void>) => Effect.Effect<void>

interface Moteur {
  readonly events: Pick<EventV2.Interface, "listen">
  readonly sessions: Pick<Session.Interface, "get" | "children">
  readonly permission: Pick<Permission.Interface, "list" | "reply">
  readonly config: Pick<Config.Interface, "get">
  readonly control: { readonly stop: Arret }
  /** Stop, tel que l'écran le demande : la conversation et toute sa descendance ; `stop` y remplace celui de `control`. */
  readonly cancel: (id: SessionID, stop: Arret) => Effect.Effect<void>
  readonly scope: Scope.Scope
}

const repond = (event: EventV2.Payload): event is EventV2.Payload<typeof PermissionV1.Event.Replied> =>
  event.type === PermissionV1.Event.Replied.type

/** Écoute les réponses aux cartes : `Permission.reply` attend cette écoute avant d'apprendre le refus à l'agent. */
export const ecouter = Effect.fn("KuaRefus.ecouter")(function* (moteur: Moteur) {
  const descendance = (id: SessionID): Effect.Effect<SessionID[]> =>
    Effect.gen(function* () {
      const enfants = yield* moteur.sessions.children(id)
      const suite = yield* Effect.forEach(enfants, (enfant) => descendance(enfant.id))
      return [id, ...suite.flat()]
    })

  const fermerLesCartes = Effect.fn("KuaRefus.fermerLesCartes")(function* (famille: readonly SessionID[]) {
    const ouvertes = (yield* moteur.permission.list()).filter((carte) => famille.includes(carte.sessionID))
    // Une carte déjà fermée par une autre réponse n'est plus là : rien à faire.
    for (const { id } of ouvertes) yield* moteur.permission.reply({ requestID: id, reply: "reject" }).pipe(Effect.ignore)
  })

  const arreter = Effect.fn("KuaRefus.arreter")(function* (refusee: SessionID) {
    if ((yield* moteur.config.get()).experimental?.continue_loop_on_deny === true) return
    const tete = yield* racine(moteur.sessions, yield* moteur.sessions.get(refusee))
    const famille = yield* descendance(tete)
    const pause = yield* Deferred.make<void>()
    // La famille est déjà arrêtée plus bas : l'arrêter une seconde fois ferait oublier une commande envoyée entre les deux.
    const stop: Arret = (id, travail) => (famille.includes(id) ? travail : moteur.control.stop(id, travail))
    const arret = Deferred.succeed(pause, undefined).pipe(
      Effect.andThen(finDuTour(refusee)),
      Effect.andThen(moteur.cancel(tete, stop)),
      Effect.andThen(fermerLesCartes(famille)),
    )
    // Chaque `stop` pose sa pause, puis joue la suite : la dernière venue, `arret`, les trouve toutes posées.
    yield* famille
      .reduce((suite, id) => moteur.control.stop(id, suite), arret)
      .pipe(
        Effect.catchCause((cause) => Effect.logError("kua : arrêt de la famille après un refus", { refusee, cause })),
        Effect.ensuring(Deferred.succeed(pause, undefined)),
        Effect.forkIn(moteur.scope),
      )
    yield* Deferred.await(pause)
  })

  const taire = yield* moteur.events.listen((event) => {
    if (!repond(event) || event.metadata?.[MARQUE] !== true) return Effect.void
    // Une panne ici ne retient pas le refus : l'agent refusé l'apprend et s'arrête quand même.
    return arreter(event.data.sessionID).pipe(
      Effect.catchCause((cause) => Effect.logError("kua : refus sans arrêt de la famille", { cause })),
    )
  })
  yield* Effect.addFinalizer(() => taire)
})

export * as KuaRefus from "./refus-famille"
