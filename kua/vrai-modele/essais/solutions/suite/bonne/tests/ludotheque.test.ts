import assert from "node:assert/strict"
import { test } from "node:test"
import * as m from "../src/ludotheque.ts"

test("un prêt de 21 jours, puis une amende au compte", () => {
  const l = m.creerLudotheque()
  m.ajouterJeu(l, { code: "go", titre: "Go" })
  assert.equal(m.emprunter(l, "ana", "go", "2027-05-04").retour, "2027-05-25")
  assert.equal(m.rendre(l, "ana", "go", "2027-05-27").amende, 100)
  assert.equal(m.soldeDu(l, "ana"), 100)
})
