import assert from "node:assert/strict"
import { test } from "node:test"
import { reserver, velosLibres } from "../src/reservations.ts"
import { VELOS } from "../src/velos.ts"

const a = (debut: string, fin: string) => ({ debut: `2027-05-04T${debut}`, fin: `2027-05-04T${fin}` })
const prises = [{ numero: "E-01", client: "Ada", creneau: a("09:00", "14:00") }]
const libre = (creneau: { debut: string; fin: string }) =>
  velosLibres(VELOS, prises, creneau).some(({ numero }) => numero === "E-01")

test("juste avant et juste après : libre", () => {
  assert.equal(libre(a("08:00", "09:00")), true)
  assert.equal(libre(a("14:00", "15:00")), true)
  assert.equal(libre(a("16:00", "17:00")), true)
})

test("une minute de trop, le même créneau, un créneau dedans ou autour : pris", () => {
  for (const creneau of [a("08:00", "09:01"), a("13:59", "15:00"), a("09:00", "14:00"), a("10:00", "11:00"), a("08:00", "18:00")])
    assert.equal(libre(creneau), false, JSON.stringify(creneau))
})

test("un vélo pris reste refusé, un autre reste libre", () => {
  assert.throws(() => reserver(VELOS, prises, { numero: "E-01", client: "Blaise", creneau: a("13:59", "15:00") }))
  assert.equal(reserver(VELOS, prises, { numero: "V-01", client: "Blaise", creneau: a("09:00", "14:00") }).length, 2)
})
