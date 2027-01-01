// kua_change: fichier propre à Kua. Le refus d'une annexe, vu par le serveur : une seule erreur par refus (une seule carte
// à l'écran) et une réponse 400, que l'éditeur ne retente pas. Les refus eux-mêmes : test/kua/annexe.test.ts.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test"
import * as Log from "@opencode-ai/core/util/log"
import { GlobalBus } from "../../src/bus/global"
import { Server } from "../../src/server/server"
import { resetDatabase } from "../fixture/db"
import { disposeAllInstances, tmpdir } from "../fixture/fixture"

void Log.init({ print: false })
setDefaultTimeout(90_000)

afterEach(async () => {
  await disposeAllInstances()
  await resetDatabase()
}, 15_000)

const poster = (dir: string, chemin: string, corps: object) =>
  Server.Default().app.request(chemin, {
    method: "POST",
    headers: { "x-kilo-directory": dir, "content-type": "application/json" },
    body: JSON.stringify(corps),
  })

async function annexe(dir: string) {
  const reponse = await poster(dir, "/session", {
    permission: [{ permission: "kua_annexe", pattern: "ses_principale", action: "deny" }],
  })
  return ((await reponse.json()) as { id: string }).id // as: la réponse de création porte l'identifiant
}

/** Les erreurs que l'écran reçoit, et de quoi attendre la première d'une conversation. */
function ecouter() {
  const vues: string[] = []
  const attentes = new Map<string, () => void>()
  const recevoir = (event: { payload?: { type?: string; properties?: { sessionID?: string } } }) => {
    if (event.payload?.type !== "session.error") return
    const id = event.payload.properties?.sessionID ?? ""
    vues.push(id)
    attentes.get(id)?.()
  }
  GlobalBus.on("event", recevoir)
  return {
    vues,
    attendre: (id: string) =>
      new Promise<void>((fini) => (vues.includes(id) ? fini() : void attentes.set(id, fini))),
    [Symbol.dispose]: () => void GlobalBus.off("event", recevoir),
  }
}

describe("kua annexe : refus dit une fois", () => {
  test("une sous-tâche : une seule erreur, pas une seconde sans la phrase", async () => {
    await using tmp = await tmpdir({ git: true })
    using ecoute = ecouter()
    const demander = async () => {
      const id = await annexe(tmp.path)
      await poster(tmp.path, `/session/${id}/prompt_async`, {
        parts: [{ type: "subtask", agent: "general", description: "d", prompt: "p" }],
      })
      await ecoute.attendre(id)
      return id
    }
    const premiere = await demander()
    // Quand l'erreur de la seconde demande est arrivée, tout ce que la première devait publier l'est.
    await demander()
    expect(ecoute.vues.filter((id) => id === premiere)).toHaveLength(1)
  })

  test("une commande du terminal : une réponse 400, qui porte la phrase", async () => {
    await using tmp = await tmpdir({ git: true })
    const id = await annexe(tmp.path)
    const reponse = await poster(tmp.path, `/session/${id}/shell`, { agent: "code", command: "true" })
    expect(reponse.status).toBe(400)
    expect(await reponse.text()).toContain("A side conversation only reads and searches")
  })
})
