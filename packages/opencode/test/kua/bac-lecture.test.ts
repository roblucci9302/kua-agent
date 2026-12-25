// kua_change: les outils qui lisent ou écrivent un fichier dans le moteur, hors du bac du système (M12a, partie G).
//
// La couture : les vrais outils, appelés comme par le modèle. Aucun ne rend une clé, même par un lien du projet, et la
// suite d'une sortie coupée ne suit pas un lien.
import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test"
import { appendFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Cause, Effect, Exit, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/unstable/http"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import * as Auth from "@/auth"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { GenerateImageTool } from "@/kilocode/tool/generate-image"
import { SendFileTool } from "@/kilocode/tool/send-file"
import { LieuxCourants } from "@/kua/bac"
import { MessageID, SessionID } from "@/session/schema"
import { ApplyPatchTool } from "@/tool/apply_patch"
import { EditTool } from "@/tool/edit"
import type * as Tool from "@/tool/tool"
import { WriteTool } from "@/tool/write"
import { disposeAllInstances, provideInstance } from "../fixture/fixture"
import { creerMonde, detruireMondes, FAUSSE_CLE, type Monde } from "./decor-bac"
import { couche } from "./decor-outils"

const REFUS = "never reads this location"
const CLE_D_IMAGES = process.env.OPENROUTER_API_KEY
const statut = spyOn(KiloSessions, "remoteStatus")

afterEach(() => {
  statut.mockReset()
  if (CLE_D_IMAGES === undefined) delete process.env.OPENROUTER_API_KEY
  else process.env.OPENROUTER_API_KEY = CLE_D_IMAGES
})
afterAll(async () => {
  await disposeAllInstances()
  detruireMondes()
})

/** Ce que le fournisseur d'images a reçu : tout ce qui y part a quitté la machine. */
const envois: string[] = []
const reseau = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((requete) =>
    Effect.sync(() => {
      envois.push(JSON.stringify(requete.body))
      return HttpClientResponse.fromWeb(requete, new Response("{}", { status: 200 }))
    }),
  ),
)
const complete = Layer.mergeAll(couche, AppNodeBuilder.build(Auth.node), reseau)

/** Un appel d'outil, ce qu'il a rendu ou refusé, et tout ce qu'il a montré en demandant une permission. */
async function appeler<A, E>(
  monde: Monde,
  outil: (ctx: Tool.Context) => Effect.Effect<A, E, Layer.Success<typeof complete>>,
) {
  const demandes: unknown[] = []
  const ctx: Tool.Context = {
    sessionID: SessionID.make("ses_kua_bac_lecture"),
    messageID: MessageID.make("msg_kua_bac_lecture"),
    callID: "appel",
    agent: "code",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    ask: (demande) => Effect.sync(() => void demandes.push(demande)),
  }
  const issue = await Effect.runPromise(
    provideInstance(monde.projet)(outil(ctx)).pipe(
      Effect.exit,
      Effect.provideService(LieuxCourants, monde.lieux),
      Effect.provide(complete),
    ),
  )
  const rendu = Exit.isSuccess(issue) ? JSON.stringify(issue.value) : String(Cause.squash(issue.cause))
  return { rendu, tout: rendu + JSON.stringify(demandes) }
}

/** Les chemins par lesquels une clé pourrait être demandée : le sien, et un lien ordinaire du projet. */
function chemins(monde: Monde) {
  symlinkSync(path.join(monde.maison, ".ssh"), path.join(monde.projet, "images"))
  writeFileSync(path.join(monde.projet, "ordinaire.txt"), "contenu-ordinaire")
  return [path.join(monde.maison, ".ssh", "id_essai"), "images/id_essai", path.join(monde.projet, "images", "id_essai")]
}

describe("kua bac : lecture", () => {
  test("`send_file` n'envoie pas une clé, et envoie un fichier ordinaire", async () => {
    const monde = creerMonde()
    statut.mockReturnValue({ enabled: true, connected: true })
    const envoyer = (fichier: string) =>
      appeler(monde, (ctx) =>
        Effect.gen(function* () {
          return yield* (yield* (yield* SendFileTool).init()).execute({ path: fichier }, ctx)
        }),
      )
    for (const cle of chemins(monde)) {
      const { rendu, tout } = await envoyer(cle)
      expect([cle, rendu]).toEqual([cle, expect.stringContaining(REFUS)])
      expect(tout).not.toContain(Buffer.from(FAUSSE_CLE).toString("base64"))
    }
    const base64 = Buffer.from("contenu-ordinaire").toString("base64")
    expect((await envoyer("ordinaire.txt")).rendu).toContain(base64)
  })

  test("`generate_image` n'envoie pas une clé comme image de départ", async () => {
    const monde = creerMonde()
    process.env.OPENROUTER_API_KEY = "fausse-cle-de-fournisseur"
    const dessiner = (image: string) =>
      appeler(monde, (ctx) =>
        Effect.gen(function* () {
          const outil = yield* (yield* GenerateImageTool).init()
          return yield* outil.execute({ prompt: "x", path: "sortie.png", image }, ctx)
        }),
      )
    for (const cle of chemins(monde)) {
      envois.length = 0
      const { rendu } = await dessiner(cle)
      expect([cle, rendu]).toEqual([cle, expect.stringContaining(REFUS)])
      expect(envois).toEqual([])
    }
    await dessiner("ordinaire.txt")
    expect(envois).toHaveLength(1)
  })

  test("`edit`, `write` et `apply_patch` refusent une clé avant de la lire", async () => {
    const monde = creerMonde()
    for (const cle of chemins(monde).filter(path.isAbsolute)) {
      const refus = [
        await appeler(monde, (ctx) =>
          Effect.gen(function* () {
            const outil = yield* (yield* EditTool).init()
            return yield* outil.execute({ filePath: cle, oldString: "fausse", newString: "vraie" }, ctx)
          }),
        ),
        await appeler(monde, (ctx) =>
          Effect.gen(function* () {
            return yield* (yield* (yield* WriteTool).init()).execute({ filePath: cle, content: "x" }, ctx)
          }),
        ),
        await appeler(monde, (ctx) =>
          Effect.gen(function* () {
            const outil = yield* (yield* ApplyPatchTool).init()
            const patchText = `*** Begin Patch\n*** Update File: ${cle}\n@@\n-${FAUSSE_CLE}\n+x\n*** End Patch`
            return yield* outil.execute({ patchText }, ctx)
          }),
        ),
      ]
      for (const { rendu } of refus) expect([cle, rendu]).toEqual([cle, expect.stringContaining(REFUS)])
      // `edit` et `write` montrent l'ancien texte dans leur question : la clé n'y paraît pas.
      expect(refus.map(({ tout }) => tout).join("\n")).not.toContain(FAUSSE_CLE)
      expect(readFileSync(path.join(monde.maison, ".ssh", "id_essai"), "utf8")).toBe(FAUSSE_CLE)
    }
  })

  test("la suite d'une sortie coupée s'ajoute au fichier, jamais à travers un lien", async () => {
    const { suiteDeSortie } = await import("@/kua/bac")
    const monde = creerMonde()
    const garde = path.join(monde.racine, "gardees")
    mkdirSync(garde)
    const fichier = path.join(garde, "tool_1")
    writeFileSync(fichier, "debut\n")
    const flux = suiteDeSortie(fichier)
    await new Promise<void>((fini) => flux.end("suite\n", () => fini()))
    expect(readFileSync(fichier, "utf8")).toBe("debut\nsuite\n")
    const cible = path.join(monde.dehors, "cible")
    appendFileSync(cible, "intact")
    symlinkSync(cible, path.join(garde, "tool_2"))
    expect(() => suiteDeSortie(path.join(garde, "tool_2"))).toThrow("ELOOP")
    expect(readFileSync(cible, "utf8")).toBe("intact")
  })
})
