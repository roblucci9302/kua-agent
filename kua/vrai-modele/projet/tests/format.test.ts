import assert from "node:assert/strict"
import { test } from "node:test"
import { ligneDeFacture } from "../src/facture.ts"
import { euros } from "../src/format.ts"

test("un montant en euros", () => {
  assert.equal(euros(1605), "16,05 €")
})

test("une ligne de facture", () => {
  assert.equal(ligneDeFacture("Ada", { modele: "cargo", minutes: 90, abonne: false }), "Ada : 90 min, 6,00 €")
})
