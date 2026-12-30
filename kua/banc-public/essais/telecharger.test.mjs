// kua_change: fichier propre à Kua (bancs). La prise d'un artefact, avec un faux « gh » qui rate autant de fois qu'on le lui dit.
// Usage : node --test ./essais/telecharger.test.mjs, depuis kua/banc-public.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("../telecharger.sh", import.meta.url))

/** Le faux « gh » écrit un morceau, puis rate les `rates` premières fois. */
function prendre(rates, { run = "12", dossierPris = false } = {}) {
  const lieu = mkdtempSync(join(tmpdir(), "kua-prise-"))
  const outils = join(lieu, "outils")
  mkdirSync(outils)
  const ecrire = (nom, texte) => {
    writeFileSync(join(outils, nom), `#!/bin/bash\n${texte}\n`)
    chmodSync(join(outils, nom), 0o755)
  }
  ecrire("gh", `echo x >> "${lieu}/appels"\nN="$( wc -l < "${lieu}/appels" )"\nprintf 'essai %s' "$(( N ))" > "\${@: -1}/piece"\n(( N > ${rates} ))`)
  ecrire("sleep", "exit 0")
  const dossier = join(lieu, "recus", "artefact")
  if (dossierPris) mkdirSync(dossier, { recursive: true })
  const fini = spawnSync("bash", [SCRIPT, run, "un-artefact", dossier], { encoding: "utf8", env: { PATH: `${outils}:${process.env.PATH}`, GITHUB_REPOSITORY: "x/y" } })
  const appels = existsSync(join(lieu, "appels")) ? readFileSync(join(lieu, "appels"), "utf8").length / 2 : 0
  return { code: fini.status, dit: fini.stdout, appels, piece: existsSync(join(dossier, "piece")) ? readFileSync(join(dossier, "piece"), "utf8") : undefined, dossier }
}

test("du premier coup : une seule demande, rien à signaler", () => {
  const { code, appels, piece, dit } = prendre(0)
  assert.deepEqual([code, appels, piece, dit.includes("::warning::")], [0, 1, "essai 1", false])
})

test("deux coupures : pris au troisième essai, qui se dit, sans morceau des essais ratés", () => {
  const { code, appels, piece, dit, dossier } = prendre(2)
  assert.deepEqual([code, appels, piece, dit.includes("::warning::un-artefact : pris au 3e essai")], [0, 3, "essai 3", true])
  assert.deepEqual(readdirSync(dossier), ["piece"])
  // Le juge le lit sous un autre compte.
  assert.equal(statSync(dossier).mode & 0o777, 0o755)
})

test("trois coupures : pas pu prendre, et rien n'est laissé à la place voulue", () => {
  const { code, appels, dossier } = prendre(3)
  assert.deepEqual([code, appels, existsSync(dossier)], [3, 3, false])
})

test("une demande mal formée ou un dossier déjà là : rien n'est demandé", () => {
  for (const cas of [{ run: "12;id" }, { run: "" }, { dossierPris: true }]) assert.deepEqual([prendre(0, cas).code, prendre(0, cas).appels], [2, 0])
})
