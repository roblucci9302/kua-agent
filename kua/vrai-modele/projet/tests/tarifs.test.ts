import assert from "node:assert/strict"
import { test } from "node:test"
import { prixLocation } from "../src/tarifs.ts"

test("la première demi-heure est offerte", () => {
  assert.equal(prixLocation({ modele: "ville", minutes: 30, abonne: false }), 0)
})

test("une demi-heure commencée est due", () => {
  assert.equal(prixLocation({ modele: "ville", minutes: 31, abonne: false }), 100)
})

test("un abonné paie moins", () => {
  assert.equal(prixLocation({ modele: "ville", minutes: 90, abonne: true }), 160)
})
