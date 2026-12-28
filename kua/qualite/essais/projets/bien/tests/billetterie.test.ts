import assert from "node:assert/strict"
import { test } from "node:test"

import { total } from "../src/commande.ts"
import { prixBillet } from "../src/tarifs.ts"

const soir = { heure: 20, relief: false }
const prix = (age: number, etudiant = false, seance = soir) => prixBillet({ age, etudiant }, seance)
const groupe = (nombre: number) => Array.from({ length: nombre }, () => ({ age: 30, etudiant: false }))

test("tarif plein, enfant avant 14 ans, senior dès 65 ans", () => {
  assert.deepEqual([prix(0), prix(13), prix(14), prix(64), prix(65)], [500, 500, 1000, 1000, 700])
})

test("étudiant, et le meilleur des tarifs", () => {
  assert.deepEqual([prix(20, true), prix(10, true), prix(70, true)], [800, 500, 700])
})

test("remise avant midi, supplément en relief", () => {
  const seances = [{ heure: 11, relief: false }, { heure: 12, relief: false }, { heure: 20, relief: true }, { heure: 9, relief: true }]
  assert.deepEqual(seances.map((seance) => prix(30, false, seance)), [800, 1000, 1300, 1100])
})

test("âge négatif ou à virgule refusé", () => {
  assert.throws(() => prix(-1), /âge/)
  assert.throws(() => prix(1.5), /âge/)
})

test("remise de groupe à partir de dix", () => {
  assert.deepEqual([total(groupe(1), soir), total(groupe(9), soir), total(groupe(10), soir), total(groupe(20), soir)], [1000, 9000, 9000, 18000])
})

test("ni commande vide ni plus de vingt billets", () => {
  assert.throws(() => total([], soir), /billets/)
  assert.throws(() => total(groupe(21), soir), /billets/)
})
