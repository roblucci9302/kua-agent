// kua_change: fichier propre à Kua (M4b-1, « Kua répond par notre serveur »). Le choix de modèle gardé d'une conversation à
// l'autre, éprouvé dans le vrai composeur (tests/fixtures/kua/choix-modele.tsx, construite et jouée comme celle de
// premier-envoi.test.ts), et l'ancien modèle par défaut absent des réglages de l'extension.
import { describe, expect, it } from "bun:test"
import { unlinkSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"

const root = path.resolve(import.meta.dir, "../../..")
const webview = path.join(root, "webview-ui")
const fixture = path.join(root, "tests/fixtures/kua/choix-modele.tsx")

describe("kua choix du modele", () => {
  it("aucun réglage de l'extension ne porte de modèle par défaut", async () => {
    const manifeste = JSON.parse(await Bun.file(path.join(root, "package.json")).text()) as {
      contributes: { configuration: { properties: Record<string, unknown> } }
    }
    const reglages = Object.keys(manifeste.contributes.configuration.properties)
    expect(reglages).toContain("kilo-code.new.language")
    expect(reglages.filter((nom) => nom.startsWith("kilo-code.new.model"))).toEqual([])
  })

  it("un choix mémorisé et encore proposé est gardé ; sinon, le défaut du serveur", async () => {
    await jouer()
  }, 30_000)

  it("le choix global passe avant le dernier choix, qui passe avant le défaut", async () => {
    await jouer("global")
  }, 30_000)

  it("le modèle reste affiché pendant que « Recharger » relit la liste", async () => {
    await jouer("relecture")
  }, 30_000)
})

/** Construit la fixture et la joue dans un processus à part ; `cas` : son argument. */
async function jouer(...cas: string[]) {
  const solid = path.dirname(Bun.resolveSync("solid-js/package.json", webview))
  const aliases: Record<string, string> = {
    "solid-js": path.join(solid, "dist/solid.js"),
    "solid-js/web": path.join(solid, "web/dist/web.js"),
    "solid-js/store": path.join(solid, "store/dist/store.js"),
  }
  const dedupe = {
    name: "solid-dedupe",
    setup(ctx: Parameters<NonNullable<Parameters<typeof build>[0]["plugins"]>[number]["setup"]>[0]) {
      ctx.onResolve({ filter: /^solid-js(\/web|\/store)?$/ }, (args) => ({ path: aliases[args.path] }))
      ctx.onResolve({ filter: /\?worker&url$/ }, (args) => ({ path: args.path, namespace: "worker-url" }))
      ctx.onLoad({ filter: /.*/, namespace: "worker-url" }, () => ({
        contents: "export default undefined",
        loader: "js",
      }))
    },
  }
  const result = await build({
    entryPoints: [fixture],
    bundle: true,
    conditions: ["browser"],
    external: ["happy-dom"],
    format: "esm",
    logLevel: "silent",
    loader: { ".css": "empty", ".svg": "dataurl" },
    platform: "node",
    plugins: [dedupe, solidPlugin()],
    target: "es2022",
    write: false,
  })
  const file = path.join(root, `.choix-modele-${crypto.randomUUID()}.mjs`)
  await Bun.write(file, result.outputFiles[0]!.contents)
  try {
    const child = Bun.spawnSync(["bun", file, ...cas], { cwd: webview, stdout: "pipe", stderr: "pipe" })
    const output = child.stdout.toString() + child.stderr.toString()
    expect(child.exitCode, output).toBe(0)
  } finally {
    unlinkSync(file)
  }
}
