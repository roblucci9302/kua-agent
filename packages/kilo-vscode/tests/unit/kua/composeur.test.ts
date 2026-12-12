// kua_change: fichier propre à Kua (N3, « le composeur »). La table des noms des modes, puis le composeur réel
// rendu par la fixture tests/fixtures/kua/composeur.tsx (construite comme celle de premier-envoi.test.ts et
// jouée dans un processus Bun à part) : invite de Kua en français et en anglais, sans touche, mode « Agent »,
// variante, indexation, « améliorer la demande » et bouclier d'auto-approbation (N4) absents.
import { describe, expect, it } from "bun:test"
import { unlinkSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"
import { libelleMode } from "../../../webview-ui/src/kua/modes"

const root = path.resolve(import.meta.dir, "../../..")
const webview = path.join(root, "webview-ui")
const fixture = path.join(root, "tests/fixtures/kua/composeur.tsx")

describe("kua composeur", () => {
  it("table des modes : le mode Code s'appelle Agent", () => {
    expect(libelleMode("code")).toBe("Agent")
  })

  it("table des modes : un mode que Kua ne renomme pas garde le nom de Kilo", () => {
    expect(libelleMode("plan")).toBeUndefined()
    expect(libelleMode("orchestrator")).toBeUndefined()
  })

  it("table des modes : un nom vide ou hérité d'Object n'est pas un mode de Kua", () => {
    expect(libelleMode("")).toBeUndefined()
    expect(libelleMode("toString")).toBeUndefined()
  })

  it("composeur réel : invite de Kua en français et en anglais, sans touche, mode Agent, quatre boutons masqués (bouclier compris)", async () => {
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
    const file = path.join(root, `.composeur-${crypto.randomUUID()}.mjs`)
    await Bun.write(file, result.outputFiles[0]!.contents)
    try {
      const child = Bun.spawnSync(["bun", file], { cwd: webview, stdout: "pipe", stderr: "pipe" })
      const output = child.stdout.toString() + child.stderr.toString()
      expect(child.exitCode, output).toBe(0)
    } finally {
      unlinkSync(file)
    }
  }, 30_000)
})
