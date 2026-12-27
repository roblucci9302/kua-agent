import assert from "node:assert/strict"
import { test } from "node:test"
import { TARIFS } from "../src/tarifs.ts"

test("un enfant paie moins qu'un adulte", () => {
  assert.ok(TARIFS.enfant < TARIFS.adulte)
})
