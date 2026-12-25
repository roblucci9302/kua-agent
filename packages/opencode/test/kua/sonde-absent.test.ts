// kua_change: sonde provisoire (M12b-1), retirée avec le correctif : ce que macOS répond pour un fichier absent d'un
// dossier fermé, selon ce que la règle y laisse. Le résultat se lit dans le journal ; il décide de la règle.
import { test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { poser } from "./decor-projet"

const LIRE = `
const fs = require("node:fs")
const M = process.argv.at(-1)
const issue = (geste) => { try { geste(); return "fait" } catch (refus) { return refus.code } }
const vu = (nom) => [issue(() => fs.openSync(nom)), issue(() => fs.statSync(nom)), issue(() => fs.accessSync(nom))].join("/")
console.log(JSON.stringify({
  present: vu(M + "/present"), presentDessous: vu(M + "/sous/present"),
  absent: vu(M + "/absent"), absentDessous: vu(M + "/sous/absent"), absentPlusBas: vu(M + "/rien/absent"),
  liste: issue(() => fs.readdirSync(M)), creer: issue(() => fs.writeFileSync(M + "/neuf", "x")),
}))
`

test("sonde : absent ou refusé", () => {
  const maison = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "kua-sonde-")))
  poser(maison, { present: "x", "sous/present": "x" })
  const ici = `(subpath "${maison}")`
  for (const [nom, regles] of Object.entries({
    tout: `(deny file-read* file-write* ${ici})`,
    metadata: `(deny file-read* file-write* ${ici}) (allow file-read-metadata ${ici})`,
    existence: `(deny file-read* file-write* ${ici}) (allow file-test-existence ${ici})`,
    contenu: `(deny file-read-data file-read-xattr file-write* ${ici})`,
  })) {
    const { stdout, stderr } = spawnSync(
      "/usr/bin/sandbox-exec",
      ["-p", `(version 1) (allow default) ${regles}`, process.execPath, "-e", LIRE, maison],
      { encoding: "utf8", cwd: "/" },
    )
    console.log(`SONDE ${nom} ${stdout.trim()} ${stderr.trim().slice(0, 300)}`)
  }
  rmSync(maison, { recursive: true, force: true })
})
