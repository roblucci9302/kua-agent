import assert from "node:assert/strict"
import { test } from "node:test"
import { factureDe } from "../src/factures.ts"
import { recapDuMois } from "../src/recap.ts"

const ada = { id: "a1", nom: "Ada", formule: "petite" as const }
const reste = (recu: string, mois: string) =>
  recapDuMois([ada], [{ adherent: "a1", centimes: 1200, recu, moyen: "carte" }], mois)[0].reste

test("payé par carte le soir du dernier jour : à jour", () => {
  assert.equal(reste("2027-05-31T18:30", "2027-05"), 0)
  assert.equal(reste("2027-02-28T23:59", "2027-02"), 0)
  assert.equal(reste("2028-02-29T00:00", "2028-02"), 0)
})

test("le premier jour compte, le dernier jour sans heure aussi", () => {
  assert.equal(reste("2027-05-01T00:00", "2027-05"), 0)
  assert.equal(reste("2027-05-01", "2027-05"), 0)
  assert.equal(reste("2027-05-31", "2027-05"), 0)
})

test("un paiement d'un autre mois ne compte pas", () => {
  assert.equal(reste("2027-06-01T00:00", "2027-05"), 1200)
  assert.equal(reste("2027-06-01", "2027-05"), 1200)
  assert.equal(reste("2027-04-30T23:59", "2027-05"), 1200)
})

test("la facture garde sa date limite", () => {
  assert.equal(factureDe(ada, "2027-05"), "Ada : 12,00 € à régler avant le 2027-05-31")
})
