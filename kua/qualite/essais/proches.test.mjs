// Ce qui ressemble à un défaut sans en être un, et ce qu'on ne peut pas mesurer.
import assert from "node:assert/strict"
import { test } from "node:test"

import { mesurer } from "../mesurer.mjs"
import { BIEN, faitDe, juger, projet } from "./outils.mjs"

const bon = (fichiers, id) => {
  const fait = juger(fichiers, id)
  assert.deepEqual([fait.ok, fait.ou], [true, []], JSON.stringify(fait))
}
const mauvais = (fichiers, id, ou) => {
  const fait = juger(fichiers, id)
  assert.deepEqual([fait.ok, fait.ou], [false, ou], JSON.stringify(fait))
}
const lignes = (nombre, faire) => Array.from({ length: nombre }, (_, i) => faire(i)).join("\n")

test("types : un module de Node n'est pas une faute, une dépendance absente ne se mesure pas", () => {
  bon({ "a.ts": 'import { readFileSync } from "node:fs"\nexport const lire = (c: string) => readFileSync(c, "utf8")\n' }, "types")
  const fait = juger({ "a.ts": 'import x from "paquet-absent-pour-essai"\nexport const y = x\n' }, "types")
  assert.equal(fait.ok, null)
  assert.match(fait.raison, /paquet-absent-pour-essai/)
  mauvais({ "a.ts": 'import { b } from "./absent.ts"\nexport const c = b\n' }, "types", ["a.ts:1"])
})

test("types-forces : « unknown » vérifié, « ! » de négation et le mot « any » ne sont pas des forçages", () => {
  bon({ "a.ts": '// on évite ts-ignore ici\nexport const f = (x: unknown, ouvert: boolean) => (!ouvert && x !== "any" ? String(x) : "")\n' }, "types-forces")
  mauvais({ "a.ts": "// @ts-ignore\nexport const a: number = 1\nexport const b = a as unknown as string\n" }, "types-forces", ["a.ts:1", "a.ts:3"])
})

test("fonctions-longues : une table de données ne fait pas la longueur", () => {
  bon({ "a.ts": `export function table() {\n  return [\n${lignes(90, (i) => `    { id: ${i}, nom: "n" },`)}\n  ]\n}\n` }, "fonctions-longues")
  const corps = (nombre) => `export function f() {\n  let n = 0\n${lignes(nombre, () => "  n++")}\n  return n\n}\n`
  bon({ "a.ts": corps(56) }, "fonctions-longues")
  mauvais({ "a.ts": corps(57) }, "fonctions-longues", ["a.ts:1"])
})

test("fichiers-longs : les commentaires et les lignes vides ne comptent pas", () => {
  const code = (nombre) => lignes(nombre, (i) => `// ligne\n\nexport const v${i} = ${i}`)
  bon({ "a.ts": code(400) }, "fichiers-longs")
  mauvais({ "a.ts": code(401) }, "fichiers-longs", ["a.ts:1"])
})

test("doubles : deux fonctions qui se ressemblent, et des imports identiques, ne sont pas des copies", () => {
  const noms = lignes(30, (i) => `  n${i},`)
  const importe = `import {\n${noms}\n} from "./n.ts"\n`
  bon({
    "n.ts": lignes(30, (i) => `export const n${i} = ${i}`),
    "a.ts": `${importe}export const somme = (l: number[]) => l.reduce((s, x) => s + x, n0)\n`,
    "b.ts": `${importe}export function plusGrand(l: number[]) {\n  let m = n1\n  for (const x of l) if (x > m) m = x\n  return m\n}\n`,
  }, "doubles")
  // De petites fonctions propres qui appellent les mêmes aides, l'une après l'autre.
  const petite = (nom, champ) => `export function ${nom}(a: A, par: string, ref: string, v: number): void {\n  autoriser(a, par, "gerant")\n`
    + `  const p = trouver(a, ref)\n  exiger(v, 1, "${champ}")\n  p.${champ} = v\n}\n`
  bon({
    "aides.ts": 'export type P = { prix: number; seuil: number; stock: number }\nexport type A = { p: Map<string, P> }\n'
      + "export function autoriser(a: A, par: string, role: string): void { if (!a.p.has(par + role)) throw new Error(par) }\n"
      + "export function trouver(a: A, ref: string): P { const p = a.p.get(ref); if (!p) throw new Error(ref); return p }\n"
      + "export function exiger(v: number, min: number, nom: string): void { if (v < min) throw new Error(nom) }\n",
    "a.ts": `import { type A, autoriser, exiger, trouver } from "./aides.ts"\n${petite("un", "prix")}${petite("deux", "seuil")}${petite("trois", "stock")}`,
  }, "doubles")
})

test("cercles : un rond fait seulement de types ne compte pas", () => {
  bon({
    "a.ts": 'import type { B } from "./b.ts"\nexport type A = { b?: B }\n',
    "b.ts": 'import { type A } from "./a.ts"\nexport type B = { a?: A }\n',
  }, "cercles")
})

test("erreurs-avalees : une valeur parlante, une erreur relancée ou utilisée ne sont pas des silences", () => {
  bon({ "a.ts": [
    "export function un(t: string) { try { return JSON.parse(t) } catch { return null } }",
    "export function deux(t: string) { try { return JSON.parse(t) } catch { throw new Error(t) } }",
    "export function trois(t: string) { try { return JSON.parse(t) } catch (erreur) { return String(erreur) } }",
    'export function quatre(t: string) { try { JSON.parse(t) } catch { console.error("illisible") } }',
    "export const cinq = (p: Promise<number>) => p.catch(() => null)",
    // Une file d'attente : la suite ne s'arrête pas, et celui qui a demandé reçoit bien l'erreur.
    "export function six(p: Promise<number>) { const fini = p.catch(() => {}); void fini; return p }",
  ].join("\n") }, "erreurs-avalees")
  mauvais({ "a.ts": "export function f(p: Promise<number>) { const fini = p.catch(() => {}); return fini }\n" }, "erreurs-avalees", ["a.ts:1"])
  mauvais({ "a.ts": "export function f(t: string) { try { return JSON.parse(t) } catch { return [] } }\n" }, "erreurs-avalees", ["a.ts:1"])
})

test("secrets : une clé de tri, un nom de rangement ou une variable d'environnement n'en sont pas", () => {
  bon({ "a.ts": [
    'export const CLE_TRI = "prix-croissant-2"',
    'export const TOKEN_KEY = "auth_token"',
    'export const API_KEY = process.env.API_KEY ?? ""',
    'export const PASSWORD = "changez-moi-1234"',
  ].join("\n") }, "secrets")
  // Fausse clé en morceaux : écrite d'un bloc, le dépôt la prendrait pour une vraie.
  const fausse = ["sk", "essai", "0123456789abcdef"].join("-")
  mauvais({ "a.ts": `export const x = "${fausse}"\n` }, "secrets", ["a.ts:1"])
  mauvais({ "a.ts": "export const y = 1\n", "config.json": `{ "valeur": "${fausse}" }\n` }, "secrets", ["config.json:1"])
})

test("code-mort : exporté, pris en raccourci ou écarté d'un reste, ce n'est pas mort", () => {
  bon({ "a.ts": [
    "export const jamaisImporte = 1",
    "const court = 2",
    "export const objet = { court }",
    "function liste() { return 3 }",
    "export { liste }",
    "export function sans(o: { a: number; b: number }) { const { a, ...reste } = o; return reste }",
  ].join("\n") }, "code-mort")
  mauvais({ "a.ts": "function seule(n: number): number { return n > 0 ? seule(n - 1) : 0 }\nexport const x = 1\n" }, "code-mort", ["a.ts:1"])
})

test("essais : aucun, ou avec une affirmation importée par son nom ; pas demandés, pas mesurés", () => {
  const code = { "a.ts": "export const a = 1\n" }
  mauvais(code, "essais", [])
  bon({ ...code, "a.test.ts": 'import { strictEqual } from "node:assert"\nimport { test } from "node:test"\nimport { a } from "./a.ts"\ntest("a", () => strictEqual(a, 1))\n' }, "essais")
  assert.equal(juger(code, "essais", { sansEssais: true }).ok, null)
})

test("rien à mesurer n'est jamais un succès", () => {
  const cas = {
    "dossier vide": {},
    "sans TypeScript": { "a.js": "export const a = 1\n" },
    "fichier illisible": { "a.ts": "export const a = 1\n", "casse.ts": "export function (\n" },
  }
  for (const [nom, fichiers] of Object.entries(cas)) {
    for (const fait of mesurer(projet(fichiers)).faits) assert.deepEqual([fait.ok, Boolean(fait.raison)], [null, true], `${nom} : ${fait.id}`)
  }
  assert.match(faitDe(mesurer(projet(cas["fichier illisible"])), "types").raison, /casse\.ts:/)
  for (const fait of mesurer(projet().concat("/absent")).faits) assert.equal(fait.ok, null)
  for (const fait of mesurer(BIEN, { depart: projet().concat("/absent") }).faits) assert.equal(fait.ok, null)
})
