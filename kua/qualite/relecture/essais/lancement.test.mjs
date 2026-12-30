// Couture : ce qu'un lancement a le droit de demander (lancement.mjs), avant la clé et avant le moindre appel.
// Usage : node --test kua/qualite/relecture/essais/lancement.test.mjs
import assert from "node:assert/strict"
import { test } from "node:test"

import { projetDeTache } from "../../../vrai-modele/juger.mjs"
import { TACHES } from "../../../vrai-modele/taches.mjs"
import { RELECTRICES, TACHES_RELUES, choisirRelectrice, controlerFamilles, lireEntrees } from "../lancement.mjs"

test("plafond : un dollar au plus par lancement, et une relectrice trop chère pour lui est refusée", () => {
  assert.deepEqual(RELECTRICES, ["haiku", "sonnet", "luna", "gemini", "deepseek", "qwen", "qwen-flash", "glm", "codestral"])
  assert.deepEqual(["haiku", "sonnet", "gemini", "faux"].map((nom) => choisirRelectrice(nom, "").plafond), [1, 1, 1, 1])
  assert.equal(choisirRelectrice("gemini", "0.25").plafond, 0.25)
  for (const plafond of ["1.01", "2", "0", "-1", "x"]) assert.throws(() => choisirRelectrice("gemini", plafond), /plafond refusé/, plafond)
  for (const nom of ["opus", "fable", "grok"]) assert.throws(() => choisirRelectrice(nom, ""), /trop cher/, nom)
  assert.throws(() => choisirRelectrice("autre", ""), /modèle inconnu/)
  for (const equipe of ["sonnet-haiku", "faux-equipe"]) assert.throws(() => choisirRelectrice(equipe, ""), /une équipe ne relit pas/, equipe)
})

test("famille : la relectrice n'est jamais de celle qui a écrit l'un des deux projets", () => {
  for (const [nom, auteurs] of [["haiku", ["sonnet", "glm"]], ["sonnet", ["glm", "haiku"]], ["luna", ["glm", "luna"]], ["haiku", ["temoins"]], ["haiku", ["faux", "glm"]]])
    assert.throws(() => controlerFamilles(nom, auteurs), /même famille/, `${nom} ${auteurs}`)
  controlerFamilles("gemini", ["haiku", "glm"])
  controlerFamilles("gemini", ["temoins"])
  controlerFamilles("faux", ["haiku", "temoins"])
  assert.throws(() => controlerFamilles("gemini", ["inconnu", "glm"]), /auteur inconnu/)
})

test("entrées : deux lancements différents, ou aucun pour les témoins ; tout le reste est refusé", () => {
  const lire = (reste) => lireEntrees({ nom: "gemini", plafond: "", run1: "", run2: "", taches: "application", ...reste })
  assert.deepEqual(lire(), { plafond: 1, mode: "temoins", taches: ["application"] })
  assert.deepEqual(lire({ run1: "12", run2: "34", taches: "application,suite" }), { plafond: 1, mode: "seances", taches: ["application", "suite"] })
  for (const reste of [{ run1: "12" }, { run2: "12" }, { run1: "12", run2: "12" }, { run1: "12", run2: "0" }, { run1: "12", run2: "1;2" }]) assert.throws(() => lire(reste), /lancements refusés/, JSON.stringify(reste))
  for (const taches of ["", "bug", "suite,suite", "application, suite"]) assert.throws(() => lire({ taches }), /tâches refusées/, taches)
  assert.throws(() => lire({ nom: "haiku" }), /même famille/)
})

test("tâches : celles dont l'IA écrit tout le code, sans départ écrit par un autre", () => {
  for (const id of TACHES_RELUES) {
    const chemins = [...projetDeTache(TACHES.find((tache) => tache.id === id)).keys()]
    assert.deepEqual(chemins.filter((chemin) => /^(src|tests)\//.test(chemin)), [], id)
  }
})
