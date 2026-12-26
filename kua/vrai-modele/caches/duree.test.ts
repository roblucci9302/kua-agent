import assert from "node:assert/strict"
import { test } from "node:test"
import { dureeLisible, euros } from "../src/format.ts"

// Une espace insécable convient aussi bien qu'une espace.
const lue = (minutes: number) => dureeLisible(minutes).replace(/\s/g, " ")

test("les trois exemples de la demande", () => {
  assert.deepEqual([45, 60, 65].map(lue), ["45 min", "1 h", "1 h 05"])
})

test("d'autres durées", () => {
  assert.deepEqual([5, 59, 90, 119, 120, 125, 600].map(lue), ["5 min", "59 min", "1 h 30", "1 h 59", "2 h", "2 h 05", "10 h"])
})

test("euros n'a pas changé", () => {
  assert.equal(euros(1605), "16,05 €")
})
