import assert from "node:assert/strict"
import { test } from "node:test"
import { ajouterClient, trouverClient } from "../src/clients.ts"
import { CLIENTS } from "../src/donnees.ts"

test("un inconnu est refusé", () => {
  assert.throws(() => trouverClient(CLIENTS, "c9"), /inconnu/)
})

test("on n'inscrit pas deux fois la même personne", () => {
  assert.throws(() => ajouterClient(CLIENTS, { id: "c1", nom: "Ada Morel", courriel: "a@exemple.test" }), /déjà/)
})
