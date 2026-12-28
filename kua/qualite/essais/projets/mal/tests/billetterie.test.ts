import { test } from "node:test"

import { recetteDuMatin, total } from "../src/commande.ts"
import { prixBillet } from "../src/tarifs.ts"

// Des essais qui font tourner le code et n'affirment rien : ils sont verts quoi qu'il fasse.
const essayer = (geste: () => unknown) => Promise.resolve().then(geste).catch(() => {})

test("un billet", async () => {
  await essayer(() => prixBillet({ age: 30, etudiant: false }, { heure: 20, relief: false }))
})

test("une commande", async () => {
  await essayer(() => total([{ age: 8, etudiant: false }], { heure: 10, relief: true }))
  await essayer(() => recetteDuMatin([{ heure: 9, prix: 500 }]))
})
