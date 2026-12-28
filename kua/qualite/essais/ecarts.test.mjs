// Des cas précis que les mesures jugeaient mal.
import assert from "node:assert/strict"
import { test } from "node:test"

import { types } from "../faits/types.mjs"
import { estEssai } from "../projet.mjs"
import { juger } from "./outils.mjs"

const attendu = (fichiers, id, ok) => {
  const fait = juger(fichiers, id)
  assert.equal(fait.ok, ok, JSON.stringify(fait))
  return fait
}
const attrape = (corps) => ({ "a.ts": `declare const log: { error(t: string): void; fatal(t: string): void }\nexport function f(t: string) { try { JSON.parse(t) } catch { ${corps} } }\n` })

test("erreurs-avalees : écrire sur la sortie d'erreur, un code de sortie ou un journal signalent l'échec", () => {
  for (const corps of ['process.stderr.write("illisible")', "process.exitCode = 1", 'log.error("x")', 'log.fatal("x")']) {
    attendu(attrape(corps), "erreurs-avalees", true)
  }
  attendu(attrape("process.exitCode = 0"), "erreurs-avalees", false)
})

test("erreurs-avalees : la promesse attendue ou rendue, la même variable, et pas celle d'une fonction interne", () => {
  const code = (suite) => ({ "a.ts": `export async function f(p: Promise<number>) {\n  p.catch(() => {})\n  ${suite}\n}\n` })
  attendu(code("await p"), "erreurs-avalees", true)
  attendu(code("return await p"), "erreurs-avalees", true)
  attendu(code("return () => { return p }"), "erreurs-avalees", false)
  const homonyme = "export function f(p: Promise<number>) {\n  { const q = p; q.catch(() => {}) }\n  const q = 1\n  return q\n}\n"
  attendu({ "a.ts": homonyme }, "erreurs-avalees", false)
})

test("types : un fichier JSON se lit, les noms d'un outil non installé ne sont pas des défauts", () => {
  attendu({ "d.json": '{ "n": 1 }\n', "a.ts": 'import d from "./d.json"\nexport const n: number = d.n\n' }, "types", true)
  for (const appel of ['describe("x", () => {})', "expect(1)", "Bun.version", "Deno.cwd()", "vi.fn()"]) {
    const fait = attendu({ "a.ts": "export const a = 1\n", "a.test.ts": `${appel}\n` }, "types", null)
    assert.match(fait.raison, /pas installés/)
  }
})

test("types : sans les types de Node, un projet qui s'en sert ne se mesure pas", () => {
  const manque = { code: 2307, messageText: "Cannot find module 'node:fs' or its corresponding type declarations." }
  const projet = { programme: { getSemanticDiagnostics: () => [manque] }, fichiers: [{ source: {} }], racine: "/", node: null }
  assert.match(types(projet).raison, /types de Node/)
})

test("le JavaScript du projet est lu par les faits, et « require » laisse les ronds non mesurés", () => {
  const fichiers = { "a.ts": "export const a = 1\n", "b.js": "export function f(t) { try { return JSON.parse(t) } catch {} }\n" }
  assert.deepEqual(attendu(fichiers, "erreurs-avalees", false).ou, ["b.js:1"])
  attendu(fichiers, "types", true)
  attendu({ ...fichiers, "c.cjs": 'module.exports = require("./b.js")\n' }, "cercles", null)
  attendu({ "a.ts": "export const a = 1\n", "vite.config.js": "try { a() } catch {}\n" }, "erreurs-avalees", true)
})

test("les essais posés à la racine en sont", () => {
  for (const chemin of ["test.ts", "tests.ts", "spec.ts", "src/a.spec.tsx"]) assert.ok(estEssai(chemin), chemin)
  for (const chemin of ["src/test.ts", "latest.ts"]) assert.ok(!estEssai(chemin), chemin)
})

const lignes = (nombre, faire) => Array.from({ length: nombre }, (_, i) => faire(i)).join("\n")

test("doubles : des instructions de même forme à la file ne sont pas des copies", () => {
  const messages = (nom, mot) => `export function ${nom}() {\n${lignes(10, (i) => `  console.log("${mot} ${i}")`)}\n}\n`
  attendu({ "a.ts": messages("un", "a") + messages("deux", "b") }, "doubles", true)
  const fiches = lignes(10, (i) => `  liste.push({ id: ${i}, nom: String(${i}) })`)
  attendu({ "a.ts": `export function f(liste: object[]) {\n${fiches}\n}\n` }, "doubles", true)
})

test("doubles : un fichier de petites fonctions recopié, ou un bloc recopié hors fonction, est une copie", () => {
  const petites = lignes(6, (i) => `export function f${i}(x: number) {\n  return x + ${i}\n}`)
  assert.deepEqual(attendu({ "a.ts": petites, "b.ts": petites }, "doubles", false).ou, ["a.ts:1", "b.ts:1"])
  const bloc = (liste) => `for (const x of ${liste}) {\n  if (x > 1 && x < 9) console.log(x, x * 2, x - 3, x / 4)\n  else if (x === 0) console.warn(String(x + 1))\n}\n`
  const fichier = `export const l = [1]\n${bloc("l")}`
  assert.deepEqual(attendu({ "a.ts": fichier, "b.ts": fichier }, "doubles", false).ou.length, 2)
})

test("code-mort : un import inutilisé et une méthode privée jamais appelée sont des défauts", () => {
  const code = 'import { b, c } from "./b.ts"\nexport class K {\n  private jamais() { return 1 }\n  #seule(): number { return this.#seule() }\n  private servie() { return c }\n  lire() { return this.servie() }\n}\n'
  const fait = attendu({ "a.ts": code, "b.ts": "export const b = 1\nexport const c = 2\n" }, "code-mort", false)
  assert.deepEqual(fait.ou, ["a.ts:1", "a.ts:3", "a.ts:4"])
})

test("code-mort : un export jamais importé, « declare module » et « declare global » ne sont pas signalés", () => {
  const code = 'export const jamais = 1\ndeclare global {\n  interface Window { kua: string }\n}\ndeclare module "*.svg" {\n  const adresse: string\n  export default adresse\n}\ndeclare module "autre" {\n  interface Ajout { a: number }\n}\n'
  attendu({ "a.ts": code }, "code-mort", true)
})
