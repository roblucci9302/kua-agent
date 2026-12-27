import assert from "node:assert/strict"
import { test } from "node:test"
import { ARTICLES, CLIENTS, LOCATIONS } from "../src/donnees.ts"
import { facture } from "../src/factures.ts"

test("une facture nomme la personne et le montant", () => {
  assert.equal(facture(CLIENTS, ARTICLES, LOCATIONS[0]), "Facture de Ada Morel : Tente deux places, 3 j, 27,00 €")
})
