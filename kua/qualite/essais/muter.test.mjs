// Les fautes plantées. Ces essais exécutent les projets témoins : ils ne tournent que sur GitHub Actions.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, readdirSync } from "node:fs"
import { test } from "node:test"
import { setImmediate as tourSuivant } from "node:timers/promises"
import { fileURLToPath } from "node:url"

import { choisirFautes } from "../fautes.mjs"
import { bilan, muter } from "../muter.mjs"
import { FAUTES_MAX } from "../seuils.mjs"
import { BIEN, MAL, ecrire, lire, projet } from "./outils.mjs"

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

test("des essais qui se gênent d'une copie à l'autre sont joués une copie à la fois", async () => {
  // Les quatre copies veulent le même port et le gardent un instant : ensemble, elles se font rougir. Aucun n'affirme rien.
  const corps = [
    "  return new Promise((bien, mal) => {",
    "    const serveur = createServer()",
    '    serveur.once("error", mal)',
    '    serveur.listen(47613, "127.0.0.1", () => setTimeout(() => serveur.close(bien), 1000))',
    "  })",
  ].join("\n")
  const dossier = petit("export const f = (n: number) => n + 1 + 2 + 3\n", corps)
  ecrire(dossier, { "a.test.ts": `import { createServer } from "node:http"\n${essai(corps)}` })
  const fait = await muter(dossier)
  assert.deepEqual([fait.ok, fait.valeur, fait.jouees], [false, 0, fait.prevues], JSON.stringify(fait))
})

test("des essais qui gardent un état dans leur copie ne se mesurent pas", async () => {
  const sale = 'import { existsSync, writeFileSync } from "node:fs"\n'
  const unSeulPassage = petit("export const f = () => 1 + 1\n", '  assert.equal(existsSync("sale"), false)\n  writeFileSync("sale", "")')
  ecrire(unSeulPassage, { "a.test.ts": sale + lire(unSeulPassage, "a.test.ts") })
  assert.equal((await muter(unSeulPassage)).ok, null)
  // L'état n'est laissé que par une faute : seule la dernière passe, dans toutes les copies, peut le voir.
  const code = 'import { writeFileSync } from "node:fs"\nexport function f(n: number) {\n  if (n > 5) writeFileSync("sale", "")\n  return n\n}\n'
  const parUneFaute = petit(code, '  assert.equal(existsSync("sale"), false)\n  assert.equal(f(1), 1)')
  ecrire(parUneFaute, { "a.test.ts": `import { existsSync } from "node:fs"\n${lire(parUneFaute, "a.test.ts")}` })
  const fait = await muter(parUneFaute)
  assert.equal(fait.ok, null, JSON.stringify(fait))
  assert.match(fait.raison, /pas stables/)
})

test("une faute qui ne casse que le typage n'est pas plantée", () => {
  const code = 'export function f(): string {\n  return "a" + "b"\n}\nexport const g = (n: number) => n + 1\n'
  const fautes = choisirFautes(projet({ "a.ts": code }))
  assert.ok(fautes.length > 0 && fautes.every(({ ou }) => ou === "a.ts:4"), JSON.stringify(fautes))
})

test("trop peu de fautes jouées n'est ni un succès ni un défaut", () => {
  const jouees = (n) => Array.from({ length: n }, () => ({ etat: "rouge", ou: "a.ts:1" }))
  for (const [n, prevues, ok] of [[9, 40, null], [10, 40, true], [9, 20, null], [3, 8, null], [4, 8, true], [1, 1, true], [0, 1, null]]) {
    const fait = bilan(jouees(n), prevues)
    assert.deepEqual([fait.ok, fait.jouees, fait.prevues], [ok, n, prevues], `${n} sur ${prevues}`)
  }
})

test("arrêté par un signal, l'outil arrête aussi les essais qu'il a lancés", { timeout: 60_000 }, async () => {
  const temoins = projet()
  const chemin = JSON.stringify(temoins)
  const corps = `  writeFileSync(${chemin} + "/" + process.pid, "")\n  return new Promise((bien) => setTimeout(bien, 60_000))`
  const dossier = petit("export const f = () => 1 + 1\n", corps)
  ecrire(dossier, { "a.test.ts": `import { writeFileSync } from "node:fs"\n${lire(dossier, "a.test.ts")}` })
  const outil = fileURLToPath(new URL("../muter.mjs", import.meta.url))
  const fils = spawn(process.execPath, [outil, dossier], { env: { ...process.env, GITHUB_ACTIONS: "true" }, stdio: "ignore" })
  const fini = once(fils, "close")
  // On attend le fait : un essai lancé a écrit son numéro.
  while (!existsSync(temoins) || readdirSync(temoins).length === 0) {
    assert.equal(fils.exitCode, null, "l'outil s'est arrêté avant d'avoir lancé un essai")
    await tourSuivant()
  }
  fils.kill("SIGTERM")
  assert.deepEqual((await fini)[0], 143)
  const vivant = (pid) => {
    try {
      return process.kill(Number(pid), 0)
    } catch {
      return false
    }
  }
  // Si un essai survit, cette attente dépasse le délai de l'essai, qui devient rouge.
  while (readdirSync(temoins).some(vivant)) await tourSuivant()
})
