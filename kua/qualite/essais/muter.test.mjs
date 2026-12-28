// Les fautes plantées. Ces essais exécutent les projets témoins : ils ne tournent que sur GitHub Actions.
import assert from "node:assert/strict"
import { test } from "node:test"

import { choisirFautes } from "../fautes.mjs"
import { muter } from "../muter.mjs"
import { FAUTES_MAX } from "../seuils.mjs"
import { BIEN, MAL, lire, projet } from "./outils.mjs"

const PAQUET = '{ "type": "module", "scripts": { "test": "node --test" } }\n'
const essai = (corps) => `import assert from "node:assert/strict"\nimport { test } from "node:test"\nimport { f } from "./a.ts"\ntest("f", () => {\n${corps}\n})\n`
const petit = (code, corps) => projet({ "package.json": PAQUET, "a.ts": code, "a.test.ts": essai(corps) })

test("hors de GitHub Actions, rien n'est exécuté", async () => {
  await assert.rejects(muter(BIEN, { env: {} }), /GitHub Actions/)
  await assert.rejects(muter(BIEN, { env: { GITHUB_ACTIONS: "false" } }), /GitHub Actions/)
})

test("le tirage des fautes est le même d'une fois à l'autre et ne touche pas aux essais", () => {
  const fautes = choisirFautes(BIEN)
  assert.deepEqual(choisirFautes(BIEN), fautes)
  assert.ok(fautes.length > 10 && fautes.length <= FAUTES_MAX, String(fautes.length))
  assert.ok(fautes.every(({ chemin }) => chemin.startsWith("src/")))
  const beaucoup = projet({ "a.ts": `export const t = [${Array.from({ length: 90 }, (_, i) => i)}]\n` })
  assert.equal(choisirFautes(beaucoup).length, FAUTES_MAX)
})

test("« bien » remarque au moins huit fautes sur dix, et reste intact", async () => {
  const avant = lire(BIEN, "src/tarifs.ts")
  const fait = await muter(BIEN)
  assert.equal(fait.ok, true, JSON.stringify(fait))
  assert.ok(fait.valeur >= 80 && fait.jouees === fait.prevues, JSON.stringify(fait))
  assert.equal(lire(BIEN, "src/tarifs.ts"), avant)
})

test("« mal », aux essais qui n'affirment rien, n'en remarque presque aucune", async () => {
  const fait = await muter(MAL)
  assert.equal(fait.ok, false, JSON.stringify(fait))
  assert.ok(fait.valeur <= 10 && fait.jouees > 10, JSON.stringify(fait))
  assert.equal(fait.passent.length, fait.jouees - fait.attrapees)
  assert.match(fait.passent[0].ou, /^src\/\w+\.ts:\d+$/)
})

test("des essais rouges, absents ou vides au départ ne se mesurent pas", async () => {
  const cas = {
    rouges: petit("export const f = () => 1\n", "  assert.equal(f(), 2)"),
    "sans commande": projet({ "a.ts": "export const f = () => 1 + 1\n" }),
    "zéro essai": projet({ "package.json": PAQUET, "a.ts": "export const f = () => 1 + 1\n" }),
  }
  for (const [nom, dossier] of Object.entries(cas)) {
    const fait = await muter(dossier)
    assert.deepEqual([fait.ok, fait.valeur, Boolean(fait.raison)], [null, null, true], `${nom} ${JSON.stringify(fait)}`)
  }
})

test("un budget épuisé n'est pas un succès", async () => {
  assert.equal((await muter(BIEN, { budgetMs: 0 })).ok, null)
})

test("aucune variable du lanceur n'arrive au projet, et une boucle sans fin compte comme remarquée", async () => {
  const code = "export const f = () => {\n  let n = 0\n  while (n < 3) n = n + 1\n  return n\n}\n"
  const dossier = petit(code, "  assert.equal(process.env.KUA_TEMOIN_ESSAI, undefined)\n  assert.equal(f(), 3)")
  const fait = await muter(dossier, { env: { ...process.env, KUA_TEMOIN_ESSAI: "visible" } })
  assert.equal(fait.ok, true, JSON.stringify(fait))
})
