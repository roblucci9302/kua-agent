// kua : un réveil demandé par l'agent s'enregistre et s'annule, même quand ses commandes sont tenues dans le projet : c'est
// le moteur qui tient ce registre, pas une commande. Couture : le service des réveils, appelé depuis le bac d'un outil.
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, readdirSync } from "node:fs"
import path from "node:path"
import { Effect, Layer } from "effect"
import { run } from "@kilocode/sandbox"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { EventV2 } from "@opencode-ai/core/event"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { EffectFlock } from "@opencode-ai/core/util/effect-flock"
import { EventV2Bridge } from "@/event-v2-bridge"
import { Git } from "@/git"
import { GoalLink } from "@/kilocode/session/goal/link"
import { Wakeup } from "@/kilocode/wakeup"
import { SessionID } from "@/session/schema"
import { Storage } from "@/storage/storage"
import { creerMonde, detruireMondes, ecrit, profilDe, type Monde } from "./decor-bac"

afterEach(detruireMondes)

const sessionID = SessionID.make("ses_reveil")
const evenements = Layer.mock(EventV2Bridge.Service, {
  publish: (definition, data) => Effect.succeed({ id: EventV2.ID.create(), type: definition.type, data }),
})

const registreDe = (monde: Monde) => path.join(monde.dehors, "registre")

function fiches(monde: Monde, sorte: "wakeup" | "cron") {
  const dossier = path.join(registreDe(monde), sorte, sessionID)
  return existsSync(dossier) ? readdirSync(dossier) : []
}

/** Un travail du service, appelé comme le fait un outil de l'agent : depuis le bac du projet. */
function depuisUnOutil<A, E>(monde: Monde, travail: (reveils: Wakeup.Interface) => Effect.Effect<A, E>) {
  const registre = Storage.layerFromDir(registreDe(monde)).pipe(
    Layer.provide(LayerNode.compile(LayerNode.group([FSUtil.node, Git.node]))),
  )
  const service = Wakeup.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        registre,
        evenements,
        Layer.succeed(Wakeup.Fire, Wakeup.Fire.of({ run: () => Effect.void })),
        LayerNode.compile(LayerNode.group([EffectFlock.node])),
      ),
    ),
  )
  return Effect.runPromise(
    Wakeup.Service.use((reveils) => run(profilDe(monde), travail(reveils))).pipe(Effect.provide(service)),
  )
}

describe("kua réveil dans le bac", () => {
  test("un réveil s'enregistre, puis son annulation l'efface", async () => {
    const monde = creerMonde()
    expect(ecrit(profilDe(monde), registreDe(monde))).toBe(false)
    await depuisUnOutil(monde, (reveils) =>
      Effect.gen(function* () {
        const reveil = yield* reveils.schedule({ sessionID, directory: monde.projet, prompt: "Reprends", delay: "1h" })
        expect(fiches(monde, "wakeup")).toEqual([`${reveil.id}.json`])
        expect((yield* reveils.cancel(reveil.id, sessionID))?.id).toBe(reveil.id)
        expect(fiches(monde, "wakeup")).toEqual([])
      }),
    )
  })

  test("une tâche répétée s'enregistre, puis sa suppression l'efface", async () => {
    const monde = creerMonde()
    await depuisUnOutil(monde, (reveils) =>
      Effect.gen(function* () {
        const tache = yield* reveils.cronCreate({
          sessionID,
          directory: monde.projet,
          prompt: "Vérifie",
          cron: "0 9 * * *",
        })
        expect(fiches(monde, "cron")).toEqual([`${tache.id}.json`])
        expect((yield* reveils.cronCancel(tache.id, sessionID))?.id).toBe(tache.id)
        expect(fiches(monde, "cron")).toEqual([])
      }),
    )
  })

  test("une mission finie depuis le bac n'en laisse aucun", async () => {
    const monde = creerMonde()
    await depuisUnOutil(monde, (reveils) =>
      Effect.gen(function* () {
        const ici = { sessionID, directory: monde.projet, prompt: "Reprends" }
        yield* reveils.schedule({ ...ici, delay: "1h" })
        yield* reveils.schedule({ ...ici, delay: "2h" })
        yield* reveils.cronCreate({ ...ici, cron: "0 9 * * *" })
        // Ce que fait la mission quand elle se termine (GoalLink.cleanup).
        yield* GoalLink.cleanup(sessionID)
        expect([...fiches(monde, "wakeup"), ...fiches(monde, "cron")]).toEqual([])
        expect(yield* reveils.list({ sessionID })).toEqual([])
      }),
    )
  })
})
