import assert from "node:assert/strict"
import { test } from "node:test"

import { rapport } from "../rapport.mjs"

const fait = (id, ok, reste = {}) => ({ id, nom: `Phrase ${id}`, ok, valeur: 2, ou: [], ...reste })

test("une ligne par projet, une colonne par fait, et « pas pu mesurer » à part", () => {
  const tableau = rapport([
    { projet: "un", faits: [fait("types", true), fait("secrets", null, { raison: "fichier illisible" })] },
    { projet: "deux", faits: [fait("types", false), fait("secrets", true)] },
    { projet: "un", faits: [fait("fautes-attrapees", false, { valeur: 25, attrapees: 1, jouees: 4, prevues: 6 })] },
  ])
  const lignes = tableau.split("\n")
  assert.equal(lignes[0], "| Projet | Phrase types | Phrase secrets | Phrase fautes-attrapees |")
  assert.equal(lignes[2], "| un | ✅ | ❔ pas pu mesurer | ❌ 25 % (1 sur 4 jouées, 6 prévues) |")
  // Une mesure jamais faite n'est pas une réussite.
  assert.equal(lignes[3], "| deux | ❌ 2 | ✅ | ❔ pas pu mesurer |")
  assert.match(tableau, /- un, « Phrase secrets » : fichier illisible/)
})

test("un nom de projet ne casse pas le tableau", () => {
  assert.match(rapport([{ projet: "a|b<img>", faits: [fait("types", true)] }]), /^\| a b img  \| ✅ \|$/m)
})

test("deux mesures de même nom ne s'écrasent pas, et les fautes non mesurées disent combien", () => {
  const tableau = rapport([
    { projet: "projet", faits: [fait("types", true)] },
    { projet: "projet", faits: [fait("types", false)] },
    { projet: "projet", faits: [fait("fautes-attrapees", null, { jouees: 3, prevues: 40, raison: "trop peu" })] },
  ])
  const lignes = tableau.split("\n")
  assert.equal(lignes[2], "| projet | ✅ | ❔ pas pu mesurer (3 jouées sur 40 prévues) |")
  assert.equal(lignes[3], "| projet | ❌ 2 | ❔ pas pu mesurer |")
})
