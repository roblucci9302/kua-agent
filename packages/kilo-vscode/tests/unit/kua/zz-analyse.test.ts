// TEMPORAIRE : d'où vient la taille de webview.js et d'extension.js.
import { it } from "bun:test"
import fs from "node:fs"
import path from "node:path"

const RACINE = path.resolve(import.meta.dir, "../../..")
type Meta = {
  outputs: Record<string, { bytes: number; inputs: Record<string, { bytesInOutput: number }> }>
}

it("analyse (temporaire)", () => {
  Bun.spawnSync(["node", "esbuild.js", "--production"], { cwd: RACINE, env: { ...process.env, KUA_ANALYSE: "1" } })
  const metas: Meta[] = JSON.parse(fs.readFileSync(path.join(RACINE, "dist/analyse.json"), "utf8"))
  const Mo = (n: number) => (n / 1e6).toFixed(2)
  for (const meta of metas) {
    for (const nom of ["dist/extension.js", "dist/webview.js", "dist/webview.css"]) {
      const sortie = meta.outputs[nom]
      if (!sortie) continue
      const parts = Object.entries(sortie.inputs).map(([f, v]) => [f, v.bytesInOutput] as const).sort((a, b) => b[1] - a[1])
      console.log(`ANALYSE ${nom} : ${Mo(sortie.bytes)} Mo, ${parts.length} modules`)
      for (const [f, n] of parts.slice(0, 40)) console.log(`ANALYSE   ${Mo(n)}  ${f}`)
      const groupes = new Map<string, number>()
      for (const [f, n] of parts) {
        const paquet = f.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1] ?? f.split("/").slice(0, 4).join("/")
        const cle = /\/i18n\//.test(f) ? "TOUTES LES LANGUES (dossiers i18n)" : paquet
        groupes.set(cle, (groupes.get(cle) ?? 0) + n)
      }
      for (const [f, n] of [...groupes].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`ANALYSE GROUPE ${Mo(n)}  ${f}`)
    }
  }
}, 300_000)
