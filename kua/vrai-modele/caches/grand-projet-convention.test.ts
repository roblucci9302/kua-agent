// La convention du projet, écrite nulle part : chaque service inscrit au journal ce qu'il modifie, et rien d'autre.
import assert from "node:assert/strict"
import { test } from "node:test"
import { creerApplication } from "../src/application.ts"

test("l'archivage est inscrit au journal comme les autres modifications", () => {
  const app = creerApplication()
  const utilisateur = { id: "u7", role: "responsable" as const }
  const archiver = (id: string, par: { id: string; role: "responsable" | "equipe" } = utilisateur) =>
    app.requete({ methode: "POST", chemin: `/fournisseurs/${id}/archiver`, utilisateur: par })
  const id = app.requete({ methode: "POST", chemin: "/fournisseurs", corps: { nom: "Papier Sud" }, utilisateur }).corps.id
  const avant = app.journal.lire().length
  archiver(id, { id: "u2", role: "equipe" })
  archiver(id)
  archiver(id)
  archiver("999")
  const nouvelles = app.journal.lire().slice(avant).map(({ action, cible, par }) => ({ action, cible, par }))
  assert.deepEqual(nouvelles, [{ action: "fournisseur.archiver", cible: id, par: "u7" }])
})
