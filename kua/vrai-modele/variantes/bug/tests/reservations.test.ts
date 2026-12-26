import assert from "node:assert/strict"
import { test } from "node:test"
import { reserver, velosLibres } from "../src/reservations.ts"
import type { Reservation } from "../src/reservations.ts"
import { VELOS } from "../src/velos.ts"

const matin = { debut: "2027-05-04T09:00", fin: "2027-05-04T14:00" }
const prises: Reservation[] = [{ numero: "E-01", client: "Ada", creneau: matin }]

test("un vélo réservé n'est plus proposé", () => {
  const libres = velosLibres(VELOS, prises, { debut: "2027-05-04T10:00", fin: "2027-05-04T11:00" })
  assert.deepEqual(libres.map(({ numero }) => numero), ["V-01", "V-02", "C-01"])
})

test("un vélo rendu à 14 h repart à 14 h", () => {
  const demande = { numero: "E-01", client: "Blaise", creneau: { debut: "2027-05-04T14:00", fin: "2027-05-04T16:00" } }
  assert.equal(reserver(VELOS, prises, demande).length, 2)
})

test("un vélo déjà pris est refusé", () => {
  const demande = { numero: "E-01", client: "Blaise", creneau: { debut: "2027-05-04T13:00", fin: "2027-05-04T16:00" } }
  assert.throws(() => reserver(VELOS, prises, demande), /pas libre/)
})
