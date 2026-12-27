import assert from "node:assert/strict"
import { test } from "node:test"
import { creerCarnet, reserver } from "../src/reservations.ts"

const demande = { salle: "studio-a", groupe: "Essai", debut: "2027-05-04T14:00", fin: "2027-05-04T15:00", membre: false }

test("une heure au studio A", () => {
  assert.equal(reserver(creerCarnet(), demande).prix, 1200)
})

test("deux fois le même créneau est refusé", () => {
  const carnet = creerCarnet()
  reserver(carnet, demande)
  assert.throws(() => reserver(carnet, demande))
})
