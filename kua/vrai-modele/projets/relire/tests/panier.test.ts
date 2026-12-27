import assert from "node:assert/strict"
import { test } from "node:test"
import { sansLesVides } from "../src/panier.ts"
import { prixAvecRemise } from "../src/remise.ts"

test("les lignes à zéro partent", () => {
  assert.deepEqual(sansLesVides([{ produit: "sel", quantite: 0 }, { produit: "riz", quantite: 2 }]), [{ produit: "riz", quantite: 2 }])
})

test("pas de remise pour deux articles", () => {
  assert.equal(prixAvecRemise(100, 2), 200)
})
