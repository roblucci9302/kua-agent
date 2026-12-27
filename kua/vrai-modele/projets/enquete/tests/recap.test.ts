import assert from "node:assert/strict"
import { test } from "node:test"
import { ADHERENTS } from "../src/adherents.ts"
import { recapDuMois, texteDuRecap } from "../src/recap.ts"

test("un paiement en cours de mois solde la cotisation", () => {
  const paiements = [{ adherent: "a1", centimes: 1200, recu: "2027-05-14T10:20", moyen: "carte" as const }]
  assert.equal(recapDuMois(ADHERENTS, paiements, "2027-05")[0].reste, 0)
})

test("le récapitulatif dit qui doit quoi", () => {
  const paiements = [{ adherent: "a2", centimes: 500, recu: "2027-05-03", moyen: "especes" as const }]
  assert.match(texteDuRecap(recapDuMois(ADHERENTS, paiements, "2027-05")), /Blaise : doit 15,00 €/)
})
