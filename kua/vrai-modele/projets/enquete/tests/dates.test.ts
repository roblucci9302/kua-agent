import assert from "node:assert/strict"
import { test } from "node:test"
import { dernierJourDuMois } from "../src/dates.ts"

test("le dernier jour de chaque sorte de mois", () => {
  assert.deepEqual(["2027-02", "2028-02", "2027-04", "2027-12"].map(dernierJourDuMois), ["2027-02-28", "2028-02-29", "2027-04-30", "2027-12-31"])
})
