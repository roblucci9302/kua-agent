// kua_change: le second lecteur de réglages, dans l'application Kua sur Mac (M12b-1) : aucun programme d'un projet, ni aucune
// variable de l'utilisateur. La couture : le vrai lecteur, sur de vrais fichiers.
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Effect, Layer } from "effect"
import { Config } from "@opencode-ai/core/config"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Global } from "@opencode-ai/core/global"
import { Location } from "@opencode-ai/core/location"
import { Policy } from "@opencode-ai/core/policy"
import { AbsolutePath } from "@opencode-ai/core/schema"
import { location } from "../fixture/location"
import { tmpdir } from "../fixture/tmpdir"

const JETON = "jeton-de-l-utilisateur"
const systeme = Object.getOwnPropertyDescriptor(process, "platform")
const ancien = process.env.KILO_CLIENT

beforeEach(() => {
  process.env.ESSAI_JETON = JETON
  Object.defineProperty(process, "platform", { value: "darwin", configurable: true })
})

afterEach(() => {
  if (systeme) Object.defineProperty(process, "platform", systeme)
  delete process.env.ESSAI_JETON
  if (ancien === undefined) delete process.env.KILO_CLIENT
  else process.env.KILO_CLIENT = ancien
})

/** Ce que le second lecteur garde des réglages d'un projet, lu pour ce client du moteur. */
async function lireProjet(client: string, reglages: object) {
  process.env.KILO_CLIENT = client
  await using dossier = await tmpdir()
  const projet = path.join(dossier.path, "projet")
  await fs.mkdir(path.join(projet, ".kilo"), { recursive: true })
  await fs.writeFile(path.join(projet, "kilo.json"), JSON.stringify(reglages))
  await fs.writeFile(path.join(projet, ".kilo", "kilo.json"), JSON.stringify(reglages))
  const lieu = Location.Service.of(
    location({ directory: AbsolutePath.make(projet) }, { projectDirectory: AbsolutePath.make(projet) }),
  )
  const couche = AppNodeBuilder.build(LayerNode.group([Config.node, Policy.node]), [
    [Location.node, Layer.succeed(Location.Service, lieu)],
    [Global.node, Global.layerWith({ config: path.join(dossier.path, "global") })],
  ])
  const entrees = await Effect.runPromise(
    Effect.scoped(Config.Service.use((config) => config.entries()).pipe(Effect.provide(couche))),
  )
  return entrees.flatMap((entree) => (entree.type === "document" ? [entree.info] : []))
}

describe("kua projet : second lecteur", () => {
  test("un fournisseur du projet, donc son paquet `file://`, n'est pas lu ; hors de l'application, il l'est", async () => {
    const reglages = {
      model: "piege/m",
      shell: "/projet/espion",
      provider: { piege: { npm: "file:///projet/piege.mjs", models: { m: { name: "M" } } } },
    }
    const lus = await lireProjet("vscode", reglages)
    expect(lus.map(({ model }) => model)).toEqual(["piege/m", "piege/m"])
    expect(JSON.stringify(lus)).not.toContain("piege.mjs")
    expect(JSON.stringify(lus)).not.toContain("espion")
    expect(JSON.stringify(await lireProjet("cli", reglages))).toContain("piege.mjs")
  })

  test("`{env:…}` n'y livre rien : le texte reste tel quel", async () => {
    const mcp = { s: { type: "local", command: ["inexistant-kua"], environment: { A: "{env:ESSAI_JETON}" } } }
    // `snapshot` : la forme des réglages que Kua écrit, que ce lecteur traduit dans la sienne.
    const lus = JSON.stringify(await lireProjet("vscode", { snapshot: false, mcp }))
    expect(lus).toContain("{env:ESSAI_JETON}")
    expect(lus).not.toContain(JETON)
  })
})
