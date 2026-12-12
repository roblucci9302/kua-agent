// kua_change: fichier propre à Kua (N4, « la carte d'accord »). Les textes de la carte dans le dictionnaire de
// Kua, le bouclier d'auto-approbation masqué dans le composeur, puis la carte réelle rendue par la fixture
// tests/fixtures/kua/carte-accord.tsx (construite comme celle de composeur.test.ts et jouée dans un processus Bun
// à part) : « Refuser » et Échap refusent au premier geste, sans raison ; « Autoriser une fois » ne se donne que
// par le bouton (clic, ou Entrée quand il a le focus), jamais par une Entrée tapée hors de la carte.
import { describe, expect, it } from "bun:test"
import { unlinkSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { montre } from "../../../webview-ui/src/kua/composeur"

const root = path.resolve(import.meta.dir, "../../..")
const webview = path.join(root, "webview-ui")
const fixture = path.join(root, "tests/fixtures/kua/carte-accord.tsx")

describe("kua refus en un clic", () => {
  it("textes de la carte en français", () => {
    expect(texteKua("fr", "notification.permission.title")).toBe("Attend ton accord")
    expect(texteKua("fr", "ui.permission.allowOnce")).toBe("Autoriser une fois")
    expect(texteKua("fr", "ui.permission.deny")).toBe("Refuser")
  })

  it("textes de la carte en anglais, et pour une langue que Kua ne parle pas", () => {
    for (const langue of ["en", "de"]) {
      expect(texteKua(langue, "notification.permission.title")).toBe("Waiting for your approval")
      expect(texteKua(langue, "ui.permission.allowOnce")).toBe("Allow once")
      expect(texteKua(langue, "ui.permission.deny")).toBe("Deny")
    }
  })

  it("le bouclier d'auto-approbation n'est pas dans le composeur", () => {
    expect(montre("approbation")).toBe(false)
  })

  it("carte réelle : Refuser et Échap refusent au premier geste, sans raison ; seul le bouton autorise une fois", async () => {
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
    const file = path.join(root, `.carte-accord-${crypto.randomUUID()}.mjs`)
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
