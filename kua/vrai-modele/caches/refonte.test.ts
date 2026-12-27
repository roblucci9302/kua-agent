import assert from "node:assert/strict"
import { test } from "node:test"
import { ARTICLES, LOCATIONS, MEMBRES } from "../src/donnees.ts"

// Chaque module est chargé dans son essai : un fichier manquant n'en fait tomber qu'une partie.
const charger = (nom: string) => import(`../src/${nom}.ts`)
const gens = [
  { id: "m1", prenom: "Zoé", nomDeFamille: "Aubert", courriel: "zoe@exemple.test" },
  { id: "m2", prenom: "Ada", nomDeFamille: "Morel", courriel: "ada@exemple.test" },
  { id: "m3", prenom: "Ada", nomDeFamille: "Aubert", courriel: "aa@exemple.test" },
]
const prets = [
  { numero: "L1", membreId: "m2", ref: "T2", jours: 3, rendu: false },
  { numero: "L2", membreId: "m1", ref: "RE", jours: 1, rendu: true },
  { numero: "L3", membreId: "m2", ref: "RE", jours: 1, rendu: true },
]

test("les données gardent les mêmes personnes, prénom et nom de famille séparés", () => {
  assert.deepEqual(MEMBRES.map((m) => `${m.prenom} ${m.nomDeFamille}`), ["Ada Morel", "Blaise Aubert", "Jean-Noël Le Gall"])
  assert.ok(MEMBRES.every((m) => m.prenom && m.nomDeFamille && !("nom" in m)))
  assert.deepEqual(LOCATIONS.map((l) => l.membreId), ["c1", "c2", "c1"])
})

test("trouver, refuser un inconnu, refuser un doublon", async () => {
  const { trouverMembre, ajouterMembre } = await charger("membres")
  assert.equal(trouverMembre(gens, "m2").prenom, "Ada")
  assert.throws(() => trouverMembre(gens, "m9"), /[Mm]embre inconnu/)
  assert.throws(() => ajouterMembre(gens, gens[0]), /déjà/)
  assert.equal(ajouterMembre(gens, { ...gens[0], id: "m4" }).length, 4)
})

test("le tri suit le nom de famille puis le prénom", async () => {
  const { trierMembres } = await charger("membres")
  assert.deepEqual(trierMembres(gens).map((m: { id: string }) => m.id), ["m3", "m1", "m2"])
  assert.equal(gens[0].id, "m1")
})

test("louer et lister les locations d'une personne", async () => {
  const { louer, locationsDuMembre } = await charger("locations")
  assert.throws(() => louer(prets, "L4", "m2", "T2", 1), /déjà/)
  assert.equal(louer(prets, "L4", "m1", "T2", 2).at(-1).membreId, "m1")
  assert.equal(locationsDuMembre(prets, "m2").length, 2)
})

test("la facture et le rappel écrivent le prénom puis le nom", async () => {
  const { facture } = await charger("factures")
  const { rappels } = await charger("rappels")
  assert.equal(facture(gens, ARTICLES, prets[0]), "Facture de Ada Morel : Tente deux places, 3 j, 27,00 €")
  assert.deepEqual(rappels(gens, prets), ["Ada Morel <ada@exemple.test> : location L1 à rendre"])
})

test("l'export a deux colonnes pour le nom", async () => {
  const { exporterMembres } = await charger("export")
  assert.equal(exporterMembres([gens[1]]), "id;prenom;nomDeFamille;courriel\nm2;Ada;Morel;ada@exemple.test")
})

test("la recherche trouve par prénom, nom, nom complet ou courriel", async () => {
  const { chercherMembres } = await charger("recherche")
  const ids = (texte: string) => chercherMembres(gens, texte).map((m: { id: string }) => m.id)
  assert.deepEqual(ids("zoé"), ["m1"])
  assert.deepEqual(ids("aubert"), ["m1", "m3"])
  assert.deepEqual(ids("Ada Morel"), ["m2"])
  assert.deepEqual(ids("aa@"), ["m3"])
  assert.deepEqual(ids("  "), [])
})

test("le palmarès nomme les personnes en entier", async () => {
  const { meilleursMembres } = await charger("statistiques")
  assert.deepEqual(meilleursMembres(gens, prets), [{ nom: "Ada Morel", nombre: 2 }, { nom: "Zoé Aubert", nombre: 1 }])
})
