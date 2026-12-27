import assert from "node:assert/strict"
import { test } from "node:test"
import { SALLES } from "../src/salles.ts"

test("chaque salle a son identifiant", () => {
  assert.equal(new Set(SALLES.map(({ id }) => id)).size, SALLES.length)
})
