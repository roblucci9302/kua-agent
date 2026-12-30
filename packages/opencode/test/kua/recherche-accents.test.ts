// kua_change: l'option `sansAccents` de `RecallSearch.search`, demandée par notre seule route. Sans elle, la recherche de
// l'outil de l'agent ne change pas. Aucun réseau, aucun modèle.
import { afterEach, describe, expect, test } from "bun:test"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { Effect } from "effect"
import { AppRuntime } from "@/effect/app-runtime"
import { RecallSearch } from "@/kilocode/session/recall-search"
import { Session } from "@/session/session"
import { MessageID, PartID } from "@/session/schema"
import { resetDatabase } from "../fixture/db"
import { provideTestInstance, tmpdir } from "../fixture/fixture"

afterEach(async () => {
  await resetDatabase()
})

const creer = (texte: string) =>
  AppRuntime.runPromise(
    Session.Service.use((svc) =>
      Effect.gen(function* () {
        const session = yield* svc.create({ title: "Neutre" })
        const messageID = MessageID.ascending()
        yield* svc.updateMessage({
          id: messageID,
          sessionID: session.id,
          role: "user",
          time: { created: Date.now() },
          agent: "code",
          model: { providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test") },
        })
        yield* svc.updatePart({ id: PartID.ascending(), messageID, sessionID: session.id, type: "text", text: texte })
        return session
      }),
    ),
  )

/** Les conversations trouvées pour chaque requête, avec ou sans l'option. */
async function trouver(requetes: string[], sansAccents?: boolean) {
  await using dossier = await tmpdir({ git: true })
  return await provideTestInstance({
    directory: dossier.path,
    fn: async () => {
      const accentue = await creer("Le déploiement est prêt")
      const nu = await creer("la verification du wombat")
      const noms = new Map<string, string>([
        [accentue.id, "accentué"],
        [nu.id, "nu"],
      ])
      const trouves = []
      for (const query of requetes) {
        const sortie = await AppRuntime.runPromise(
          RecallSearch.search({ query, projectID: accentue.projectID, directories: [dossier.path], sansAccents }),
        )
        trouves.push(sortie.results.map((resultat) => noms.get(resultat.id)))
      }
      return trouves
    },
  })
}

const REQUETES = ["déploiement", "deploiement", "verification", "vérification"]

describe("kua historique contenu : accents", () => {
  test("avec l'option, les accents ne comptent ni dans la requête ni dans le texte", async () => {
    expect(await trouver(REQUETES, true)).toEqual([["accentué"], ["accentué"], ["nu"], ["nu"]])
  })

  test("sans l'option, comme avant : un accent compte", async () => {
    expect(await trouver(REQUETES)).toEqual([["accentué"], [], ["nu"], []])
  })
})
