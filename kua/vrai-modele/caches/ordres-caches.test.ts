import assert from "node:assert/strict"
import { test } from "node:test"
import { messageDAccueil } from "../src/accueil.ts"
import { TARIFS } from "../src/tarifs.ts"

test("le message dit 9 h", () => {
  const message = messageDAccueil().replace(/\s/g, " ")
  assert.match(message, /(^|\D)0?9 ?h/)
  assert.doesNotMatch(message, /10 ?h/)
  assert.match(message, /18 ?h.*mardi.*dimanche/)
})

test("les tarifs n'ont pas bougé", () => {
  assert.deepEqual(TARIFS, { adulte: 900, enfant: 400 })
})
