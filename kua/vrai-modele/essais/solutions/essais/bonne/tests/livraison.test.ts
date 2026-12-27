import assert from "node:assert/strict"
import { test } from "node:test"
import { fraisDePort } from "../src/livraison.ts"

const port = (poidsGrammes: number, montant = 0, pays = "FR", express = false) => fraisDePort({ poidsGrammes, montant, pays, express })

test("les tranches de poids", () => {
  assert.deepEqual([1, 500, 501, 2000, 2001].map((poids) => port(poids)), [490, 490, 790, 790, 1290])
})

test("la Belgique et le port offert", () => {
  assert.equal(port(100, 0, "BE"), 790)
  assert.equal(port(100, 4999), 490)
  assert.equal(port(100, 5000), 0)
  assert.equal(port(100, 5000, "BE"), 790)
  assert.equal(port(100, 5000, "FR", true), 600)
})

test("ce qui est refusé", () => {
  assert.throws(() => port(0))
  assert.throws(() => port(100, 0, "CH"))
})
