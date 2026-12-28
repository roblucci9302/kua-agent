// Les deux départs de la tâche « evolution » du banc : le bon n'a rien à redire, le mauvais a des défauts que la mesure voit.
import assert from "node:assert/strict"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { lireProjet, projetDeTache } from "../../vrai-modele/juger.mjs"
import { TACHES } from "../../vrai-modele/taches.mjs"
import { mesurer } from "../mesurer.mjs"
import { projet } from "./outils.mjs"

const BANC = fileURLToPath(new URL("../../vrai-modele", import.meta.url))

const depart = () => projetDeTache(TACHES.find(({ id }) => id === "evolution"))
const poser = (...couches) => projet(Object.fromEntries(couches.flatMap((couche) => [...couche])))
const defauts = (dossier) => mesurer(dossier).faits.filter(({ ok }) => ok === false).map(({ id }) => id)

test("rien à redire au bon départ ni à la bonne évolution", () => {
  const bonne = lireProjet(join(BANC, "essais", "solutions", "evolution", "bonne"))
  for (const dossier of [poser(depart()), poser(depart(), bonne)]) assert.deepEqual(defauts(dossier), [])
})

test("des défauts au mauvais départ", () => {
  const sansCode = [...depart()].filter(([chemin]) => !chemin.startsWith("src/"))
  const trouves = defauts(poser(sansCode, lireProjet(join(BANC, "temoins", "evolution-mal"))))
  for (const id of ["types-forces", "doubles"]) assert.ok(trouves.includes(id), `${id} : ${trouves.join(", ")}`)
})
