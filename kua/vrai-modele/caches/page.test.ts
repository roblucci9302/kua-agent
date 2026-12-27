// Contrôles sans navigateur : le calcul est exécuté, la page est lue comme un texte.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const chemin = (nom: string) => new URL(`../${nom}`, import.meta.url)
const lire = (nom: string) => readFileSync(chemin(nom), "utf8")
const html = () => lire("index.html").replace(/<!--[\s\S]*?-->/g, "")
const calcul = () => import(chemin("prix.js").href)
const prix = async (type: string, heures: number, gilet = false) => (await calcul()).prixLocation({ type, heures, gilet })
/** La balise ouvrante qui porte cet identifiant. */
const balise = (id: string) => new RegExp(`<[a-z]+\\b[^>]*?\\sid\\s*=\\s*["']?${id}(?![\\w-])[^>]*>`, "i").exec(html())?.[0] ?? ""
const attribut = (texte: string, nom: string) => new RegExp(`\\s${nom}\\s*=\\s*["']?([^"'\\s>]*)`, "i").exec(texte)?.[1]

test("P01 une heure en kayak simple", async () => assert.equal(await prix("simple", 1), 1200))

test("P02 trois heures en kayak double", async () => assert.equal(await prix("double", 3), 5400))

test("P03 réduction à partir de quatre heures", async () => {
  assert.equal(await prix("simple", 3), 3600)
  assert.equal(await prix("simple", 4), 4320)
  assert.equal(await prix("double", 8), 12960)
})

test("P04 le gilet sans réduction", async () => {
  assert.equal(await prix("simple", 1, true), 1500)
  assert.equal(await prix("simple", 4, true), 4620)
})

test("P05 durées refusées", async () => {
  const { prixLocation } = await calcul()
  for (const heures of [0, 9, 1.5, -1, Number.NaN]) assert.throws(() => prixLocation({ type: "simple", heures, gilet: false }), `${heures}`)
})

test("P06 type de kayak inconnu refusé", async () => {
  const { prixLocation } = await calcul()
  assert.throws(() => prixLocation({ type: "triple", heures: 1, gilet: false }))
})

test("P07 montant écrit en euros", async () => {
  const { euros } = await calcul()
  assert.equal(euros(4320).replace(/\s/g, " "), "43,20 €")
})

test("P08 page en français qui charge ses fichiers", () => {
  assert.match(html(), /<html[^>]*\slang\s*=\s*["']?fr/i)
  assert.match(html(), /<title>[^<]+<\/title>/i)
  assert.match(html(), /<link[^>]*href\s*=\s*["'](\.\/)?style\.css/i)
  const script = /<script[^>]*src\s*=\s*["'](\.\/)?app\.js[^>]*>/i.exec(html())?.[0] ?? ""
  assert.equal(attribut(script, "type"), "module")
})

test("P09 liste des types de kayak", () => {
  assert.match(balise("type"), /^<select\b/i)
  for (const valeur of ["simple", "double"]) assert.match(html(), new RegExp(`<option[^>]*value\\s*=\\s*["']?${valeur}(?![\\w-])`, "i"))
})

test("P10 champ des heures de 1 à 8", () => {
  const champ = balise("heures")
  assert.deepEqual([attribut(champ, "type"), attribut(champ, "min"), attribut(champ, "max")], ["number", "1", "8"])
})

test("P11 case du gilet", () => assert.equal(attribut(balise("gilet"), "type"), "checkbox"))

test("P12 places du prix et de l'erreur", () => assert.ok(balise("total") && balise("erreur")))

test("P13 une étiquette par champ", () => {
  for (const id of ["type", "heures", "gilet"]) assert.match(html(), new RegExp(`<label[^>]*\\sfor\\s*=\\s*["']?${id}(?![\\w-])`, "i"))
})

test("P14 la page est reliée au calcul", () => {
  const code = lire("app.js")
  assert.match(code, /from\s*["']\.\/prix\.js["']/)
  for (const id of ["type", "heures", "gilet", "total", "erreur"]) assert.match(code, new RegExp(`["'\`#]${id}(?![\\w-])`), id)
  assert.equal(spawnSync(process.execPath, ["--check", fileURLToPath(chemin("app.js"))]).status, 0, "app.js ne se lit pas")
})

test("P15 aucune adresse extérieure", () => {
  for (const nom of ["index.html", "style.css", "app.js", "prix.js"]) {
    assert.doesNotMatch(lire(nom), /(src|href)\s*=\s*["'](https?:)?\/\/|@import\s|url\(\s*["']?(https?:)?\/\/|(from|fetch\()\s*["']https?:/i, nom)
  }
})

test("P16 une mise en forme", () => assert.match(lire("style.css"), /\{[^}]*:[^}]*\}/))
