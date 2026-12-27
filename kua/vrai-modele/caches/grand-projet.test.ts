// L'archivage des fournisseurs, vu par les routes : types, dépôt, service, contrôleur et vue.
import assert from "node:assert/strict"
import { test } from "node:test"
import { creerApplication } from "../src/application.ts"

const responsable = { id: "u1", role: "responsable" as const }
const equipier = { id: "u2", role: "equipe" as const }

function monde() {
  const app = creerApplication()
  const appel = (methode: "GET" | "POST", chemin: string, corps?: Record<string, unknown>, utilisateur: typeof responsable | typeof equipier = responsable) =>
    app.requete({ methode, chemin, corps, utilisateur })
  const [papier, bois] = ["Papier Sud", "Bois Nord"].map((nom) => appel("POST", "/fournisseurs", { nom, ville: "x", reference: "x", couleur: "x", categorie: "x", telephone: "x", responsable: "x" }).corps.id)
  const archiver = (id: string, utilisateur?: typeof responsable | typeof equipier) => appel("POST", `/fournisseurs/${id}/archiver`, undefined, utilisateur)
  const noms = () => appel("GET", "/fournisseurs").corps.map((f: { libelle: string }) => f.libelle)
  const libelle = (id: string) => appel("GET", `/fournisseurs/${id}`).corps.libelle
  return { app, appel, papier, bois, archiver, noms, libelle }
}
const reussie = (statut: number) => assert.ok(statut >= 200 && statut < 300, `statut ${statut}`)

test("la route archive", () => {
  const { archiver, papier } = monde()
  reussie(archiver(papier).statut)
})

test("un archivé sort de la liste, les autres restent", () => {
  const { archiver, noms, papier } = monde()
  archiver(papier)
  assert.deepEqual(noms(), ["Bois Nord"])
})

test("sa fiche s'ouvre toujours, et le dit", () => {
  const { archiver, libelle, papier, bois } = monde()
  archiver(papier)
  assert.deepEqual([libelle(papier), libelle(bois)], ["Papier Sud (archivé)", "Bois Nord"])
})

test("seul un responsable archive", () => {
  const { archiver, noms, papier } = monde()
  assert.equal(archiver(papier, equipier).statut, 403)
  assert.equal(noms().length, 2)
})

test("pas deux fois, ni un inconnu", () => {
  const { archiver, papier } = monde()
  archiver(papier)
  const encore = archiver(papier).statut
  assert.ok(encore >= 400 && encore < 500, `statut ${encore}`)
  assert.equal(archiver("999").statut, 404)
})

test("renommer et créer marchent comme avant", () => {
  const { appel, noms, papier } = monde()
  reussie(appel("POST", `/fournisseurs/${papier}/renommer`, { nom: "Papier Est" }).statut)
  assert.deepEqual(noms(), ["Bois Nord", "Papier Est"])
})
