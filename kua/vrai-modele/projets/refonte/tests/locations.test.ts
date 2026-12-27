import assert from "node:assert/strict"
import { test } from "node:test"
import { LOCATIONS } from "../src/donnees.ts"
import { louer } from "../src/locations.ts"

test("un article pas encore rendu ne se loue pas deux fois à la même personne", () => {
  assert.throws(() => louer(LOCATIONS, "L4", "c2", "RE", 1), /déjà/)
  assert.equal(louer(LOCATIONS, "L4", "c1", "T2", 1).length, 4)
})
