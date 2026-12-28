// Les secrets qui n'en sont pas, ceux qu'on manquait, et les projets qui font échouer l'outil.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { juger, lire, projet } from "./outils.mjs"

const outil = (nom) => fileURLToPath(new URL(`../${nom}`, import.meta.url))

test("secrets : un nom de fichier, un chemin ou un sélecteur n'en sont pas", () => {
  const fait = juger({ "a.ts": [
    'export const TOKEN_FILE = ".token.json"',
    'export const PASSWORD_FIELD = "#password"',
    'export const SECRET_PATH = "./config/secret"',
  ].join("\n") }, "secrets")
  assert.deepEqual([fait.ok, fait.ou], [true, []], JSON.stringify(fait))
})

test("secrets : un paramètre par défaut et une clé JSON à tiret sont lus, sans jamais montrer la valeur", () => {
  // Fausse valeur en morceaux : écrite d'un bloc, le dépôt la prendrait pour une vraie.
  const fausse = ["Essai", "2026", "factice"].join("-")
  const fait = juger({
    "a.ts": `export function f(password = "${fausse}") { return password }\n`,
    "c.json": `{ "api-key": "${fausse}" }\n`,
  }, "secrets")
  assert.deepEqual([fait.ok, fait.ou], [false, ["a.ts:1", "c.json:1"]], JSON.stringify(fait))
  assert.ok(!JSON.stringify(fait).includes(fausse))
})

test("un projet illisible n'arrête pas la séance, et ne passe ni pour bon ni pour mauvais", () => {
  const seance = projet({
    "m1/taches/application/projet/a.ts": "export const a = 1\n",
    "m2/taches/application/projet/a.ts": "export const a = 1\n",
  })
  const ferme = join(seance, "m1/taches/application/projet/ferme")
  mkdirSync(ferme)
  chmodSync(ferme, 0o000)
  const sortie = projet()
  try {
    execFileSync(process.execPath, [outil("mesurer-seance.mjs"), seance, sortie])
  } finally {
    chmodSync(ferme, 0o700)
  }
  const faits = (nom) => JSON.parse(lire(sortie, `${nom}-application.json`)).faits
  assert.ok(faits("m1").every(({ ok, raison }) => ok === null && raison), lire(sortie, "m1-application.json"))
  assert.ok(faits("m2").some(({ ok }) => ok === true))
})

test("un nom de fichier avec un retour à la ligne ne fabrique pas de ligne dans le journal", () => {
  const dossier = projet({ "a\nfaux.ts": "export const f = (x: any) => x\n" })
  const { stdout } = spawnSync(process.execPath, [outil("mesurer.mjs"), dossier], { encoding: "utf8" })
  assert.match(stdout, /a faux\.ts:1/)
  assert.doesNotMatch(stdout, /^faux/m)
})
