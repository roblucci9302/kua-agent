// Les deux projets témoins : le même sujet, l'un bien construit, l'autre pas. Chaque fait doit les départager.
import assert from "node:assert/strict"
import { test } from "node:test"

import { FAITS, codeDe, mesurer } from "../mesurer.mjs"
import { BIEN, MAL, faitDe, lieu } from "./outils.mjs"

const bien = mesurer(BIEN)
const mal = mesurer(MAL)
const tarifs = (motif) => lieu(MAL, "src/tarifs.ts", motif)
const commande = (motif) => lieu(MAL, "src/commande.ts", motif)
const remise = (motif) => lieu(MAL, "src/remise.ts", motif)

const ATTENDUS = {
  types: [tarifs("return prix / 100")],
  "types-forces": [commande("as any"), commande("liste[0]!"), tarifs("spectateur: any")],
  "fonctions-longues": [tarifs("function prixBillet")],
  "fichiers-longs": ["src/catalogue.ts:1"],
  doubles: [commande("function recetteDuMatin"), remise("function recetteDuSoir")],
  cercles: [commande('from "./remise.ts"'), remise('from "./commande.ts"')],
  "erreurs-avalees": [commande("catch {}"), commande("envoi.catch")],
  secrets: [tarifs("const MOT_DE_PASSE_CAISSE")],
  "code-mort": [tarifs("function ancienTarif")],
  essais: [lieu(MAL, "tests/billetterie.test.ts", 'test("un billet"')],
}

test("les deux témoins passent par tous les faits", () => {
  const ids = FAITS.map(({ id }) => id)
  assert.deepEqual(Object.keys(ATTENDUS), ids)
  assert.deepEqual(bien.faits.map(({ id }) => id), ids)
})

for (const [id, ou] of Object.entries(ATTENDUS)) {
  test(`${id} : bon sur « bien »`, () => {
    const fait = faitDe(bien, id)
    assert.deepEqual([fait.ok, fait.ou], [true, []], JSON.stringify(fait))
  })
  test(`${id} : défaut sur « mal », au bon endroit`, () => {
    const fait = faitDe(mal, id)
    assert.deepEqual([fait.ok, [...fait.ou].sort()], [false, [...ou].sort()], JSON.stringify(fait))
  })
}

test("la valeur d'un secret ne sort jamais de la mesure", () => {
  assert.doesNotMatch(JSON.stringify(mal), /factice/)
})

test("la part de code en double est rendue en pour cent", () => {
  const { valeur } = faitDe(mal, "doubles")
  assert.ok(valeur > 0 && valeur < 100, String(valeur))
  assert.equal(faitDe(bien, "doubles").valeur, 0)
})

test("chaque fait a une phrase et la sortie dit le verdict", () => {
  for (const { nom } of bien.faits) assert.ok(nom.length > 20, nom)
  assert.deepEqual([codeDe(bien.faits), codeDe(mal.faits), codeDe(mesurer(BIEN, { sansEssais: true }).faits)], [0, 1, 3])
})
